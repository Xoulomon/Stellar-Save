/**
 * Storybook stories for Input UI primitive — Issue #2201
 *
 * Documents all type variants, states, and validation feedback.
 * All colours from design tokens; no inline styles.
 */
import type { Meta, StoryObj } from '@storybook/react';
import { Input } from './Input';

const meta: Meta<typeof Input> = {
  title: 'UI Primitives/Input',
  component: Input,
  tags: ['autodocs'],
  argTypes: {
    type: {
      control: 'select',
      options: ['text', 'email', 'password', 'number', 'tel', 'url', 'search'],
    },
    required: { control: 'boolean' },
    disabled: { control: 'boolean' },
  },
};

export default meta;
type Story = StoryObj<typeof Input>;

// ── Basic ─────────────────────────────────────────────────────────────────────

export const Default: Story = {
  args: { label: 'Name', placeholder: 'Enter your name' },
};

export const WithHelperText: Story = {
  args: {
    label: 'Email',
    type: 'email',
    placeholder: 'you@example.com',
    helperText: 'We will never share your email.',
  },
};

export const WithError: Story = {
  args: {
    label: 'Amount',
    type: 'number',
    error: 'Amount must be greater than zero.',
    value: '-1',
  },
};

export const Required: Story = {
  args: {
    label: 'Wallet address',
    required: true,
    placeholder: 'GABC…',
  },
};

export const Disabled: Story = {
  args: {
    label: 'Group name',
    value: 'Stellar Savers',
    disabled: true,
  },
};

export const Password: Story = {
  args: {
    label: 'Password',
    type: 'password',
    placeholder: '••••••••',
  },
};

export const Search: Story = {
  args: {
    label: 'Search',
    type: 'search',
    placeholder: 'Search groups…',
  },
};

// ── All states at a glance ────────────────────────────────────────────────────

export const AllStates: Story = {
  render: () => (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem', maxWidth: '20rem' }}>
      <Input label="Default" placeholder="Enter value" />
      <Input label="With helper" helperText="Must be unique" placeholder="Group name" />
      <Input label="With error" error="This field is required" value="" />
      <Input label="Required" required placeholder="Stellar address" />
      <Input label="Disabled" value="Read only" disabled />
    </div>
  ),
};
