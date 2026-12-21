import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it } from 'vitest';

import i18n from '../i18n';
import ErrorPage from '../pages/ErrorPage';
import NotFoundPage from '../pages/NotFoundPage';

const wrap = (ui: React.ReactElement) => render(<MemoryRouter>{ui}</MemoryRouter>);

afterEach(async () => {
  await i18n.changeLanguage('en');
});

describe('NotFoundPage locale switching', () => {
  it('renders English by default', () => {
    wrap(<NotFoundPage />);
    expect(screen.getByText('Page Not Found')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Go Back Home' })).toBeInTheDocument();
  });

  it('renders French after switching language', async () => {
    await i18n.changeLanguage('fr');
    wrap(<NotFoundPage />);
    expect(screen.getByText('Page introuvable')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: "Retour à l'accueil" })).toBeInTheDocument();
  });

  it('renders Yoruba after switching language', async () => {
    await i18n.changeLanguage('yo');
    wrap(<NotFoundPage />);
    expect(screen.getByText('A kò rí ojú-ìwé náà')).toBeInTheDocument();
  });
});

describe('ErrorPage locale switching', () => {
  it('renders English by default', () => {
    wrap(<ErrorPage />);
    expect(screen.getByText('UPS... Something Went Wrong')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Retry' })).toBeInTheDocument();
  });

  it('renders French after switching language', async () => {
    await i18n.changeLanguage('fr');
    wrap(<ErrorPage />);
    expect(screen.getByRole('button', { name: 'Réessayer' })).toBeInTheDocument();
  });
});
