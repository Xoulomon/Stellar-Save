import { render, screen, waitFor, act } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React, { useState } from 'react';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

import { useWalletSigning, WalletSigningProvider } from './WalletSigningProvider';

// Mock StellarWalletsKit
vi.mock('@creit.tech/stellar-wallets-kit', () => ({
  StellarWalletsKit: {
    signTransaction: vi.fn(),
    signMessage: vi.fn(),
  },
}));

type MockedKit = {
  signTransaction: ReturnType<typeof vi.fn>;
  signMessage: ReturnType<typeof vi.fn>;
};

const Probe = () => {
  const ctx = useWalletSigning();
  const [result, setResult] = useState<string | null>(null);
  const [rejection, setRejection] = useState<string | null>(null);

  return (
    <div>
      <div data-testid="status">{ctx.signingStatus}</div>
      <div data-testid="error">{ctx.signingError ?? 'no-error'}</div>
      <div data-testid="result">{result ?? 'none'}</div>
      <div data-testid="rejection">{rejection ?? 'none'}</div>
      <button
        onClick={() => {
          void ctx
            .signTransaction('xdr-data', { networkPassphrase: 'test' })
            .then((signed) => setResult(signed))
            .catch((err) => setRejection(err instanceof Error ? err.message : String(err)));
        }}
      >
        Sign
      </button>
      <button
        onClick={() => {
          void ctx
            .signMessage('hello')
            .then((signed) => setResult(signed))
            .catch((err) => setRejection(err instanceof Error ? err.message : String(err)));
        }}
      >
        SignMessage
      </button>
      <button onClick={() => ctx.confirmTransaction('tx-1')}>Confirm</button>
      <button onClick={() => ctx.resetSigningStatus()}>Reset</button>
    </div>
  );
};

function renderProbe() {
  return render(
    <WalletSigningProvider>
      <Probe />
    </WalletSigningProvider>
  );
}

async function mockedKit(): Promise<MockedKit> {
  const { StellarWalletsKit } = await import('@creit.tech/stellar-wallets-kit');
  return StellarWalletsKit as unknown as MockedKit;
}

describe('WalletSigningProvider', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  it('initializes the signing flow in the idle status', () => {
    renderProbe();
    expect(screen.getByTestId('status')).toHaveTextContent('idle');
    expect(screen.getByTestId('error')).toHaveTextContent('no-error');
  });

  it('tracks signing → pending and returns the signed XDR on success', async () => {
    const kit = await mockedKit();
    let resolveSign!: (value: { signedTxXdr: string }) => void;
    kit.signTransaction.mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveSign = resolve;
        })
    );

    renderProbe();

    await act(async () => {
      await userEvent.click(screen.getByText('Sign'));
    });
    // The wallet prompt is open while the signature request is in flight.
    expect(screen.getByTestId('status')).toHaveTextContent('signing');

    await act(async () => {
      resolveSign({ signedTxXdr: 'signed-xdr' });
    });

    await waitFor(() => {
      expect(screen.getByTestId('status')).toHaveTextContent('pending');
    });
    expect(screen.getByTestId('result')).toHaveTextContent('signed-xdr');
    expect(kit.signTransaction).toHaveBeenCalledWith('xdr-data', {
      networkPassphrase: 'test',
    });
  });

  it('transitions to failed and rethrows the original error on signing failure', async () => {
    const kit = await mockedKit();
    kit.signTransaction.mockRejectedValue(new Error('User rejected transaction'));

    renderProbe();

    await act(async () => {
      await userEvent.click(screen.getByText('Sign'));
    });

    await waitFor(() => {
      expect(screen.getByTestId('status')).toHaveTextContent('failed');
    });
    expect(screen.getByTestId('error')).toHaveTextContent('User rejected transaction');
    expect(screen.getByTestId('rejection')).toHaveTextContent('User rejected transaction');
  });

  it('moves pending → confirmed via confirmTransaction and resets to idle', async () => {
    const kit = await mockedKit();
    kit.signTransaction.mockResolvedValue({ signedTxXdr: 'signed-xdr' });

    renderProbe();

    await act(async () => {
      await userEvent.click(screen.getByText('Sign'));
    });
    await waitFor(() => {
      expect(screen.getByTestId('status')).toHaveTextContent('pending');
    });

    await act(async () => {
      await userEvent.click(screen.getByText('Confirm'));
    });
    expect(screen.getByTestId('status')).toHaveTextContent('confirmed');

    await act(async () => {
      await userEvent.click(screen.getByText('Reset'));
    });
    expect(screen.getByTestId('status')).toHaveTextContent('idle');
  });

  it('resets to idle after a failure and clears the error message', async () => {
    const kit = await mockedKit();
    kit.signTransaction.mockRejectedValue(new Error('Network error'));

    renderProbe();

    await act(async () => {
      await userEvent.click(screen.getByText('Sign'));
    });
    await waitFor(() => {
      expect(screen.getByTestId('status')).toHaveTextContent('failed');
    });

    await act(async () => {
      await userEvent.click(screen.getByText('Reset'));
    });
    expect(screen.getByTestId('status')).toHaveTextContent('idle');
    expect(screen.getByTestId('error')).toHaveTextContent('no-error');
  });

  it('ignores confirmTransaction while idle (no illegal transitions)', async () => {
    renderProbe();

    await act(async () => {
      await userEvent.click(screen.getByText('Confirm'));
    });

    expect(screen.getByTestId('status')).toHaveTextContent('idle');
  });

  it('signMessage still returns the wallet signature without disturbing the transaction flow', async () => {
    const kit = await mockedKit();
    kit.signMessage.mockResolvedValue({ signedMessage: 'signed-message' });

    renderProbe();

    await act(async () => {
      await userEvent.click(screen.getByText('SignMessage'));
    });

    await waitFor(() => {
      expect(screen.getByTestId('result')).toHaveTextContent('signed-message');
    });
    expect(screen.getByTestId('status')).toHaveTextContent('idle');
  });

  it('signMessage falls back to the base64 signature when no signedMessage is returned', async () => {
    const kit = await mockedKit();
    kit.signMessage.mockResolvedValue({ signature: 'base64-signature' });

    renderProbe();

    await act(async () => {
      await userEvent.click(screen.getByText('SignMessage'));
    });

    await waitFor(() => {
      expect(screen.getByTestId('result')).toHaveTextContent('base64-signature');
    });
  });

  it('throws when the current wallet does not support message signing (unchanged behavior)', async () => {
    const { StellarWalletsKit } = await import('@creit.tech/stellar-wallets-kit');
    Object.defineProperty(StellarWalletsKit, 'signMessage', { value: undefined });

    renderProbe();

    await act(async () => {
      await userEvent.click(screen.getByText('SignMessage'));
    });

    await waitFor(() => {
      expect(screen.getByTestId('rejection')).toHaveTextContent(
        'Message signing is not supported by the current wallet.'
      );
    });
    expect(screen.getByTestId('status')).toHaveTextContent('idle');
  });
});
