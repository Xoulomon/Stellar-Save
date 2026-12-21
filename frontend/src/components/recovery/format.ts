/** Display helpers shared by the recovery panels. */
import { formatAddress } from '@shared-utils/formatting';

/** Abbreviate a Stellar address for display: `GABCDE…WXYZ`. */
export function shortenAddress(addr: string): string {
  return formatAddress(addr, { ellipsis: '…' });
}
