/**
 * Storybook stories for Modal UI primitive — Issue #2201
 *
 * Documents open/closed states, title/description, footer actions,
 * and accessibility props. All colours from design tokens.
 */
import type { Meta, StoryObj } from '@storybook/react';
import { useState } from 'react';
import { Button } from './Button';
import { Modal } from './Modal';

const meta: Meta<typeof Modal> = {
  title: 'UI Primitives/Modal',
  component: Modal,
  tags: ['autodocs'],
  parameters: {
    // Prevent Storybook from rendering the closed modal in docs
    docs: { story: { inline: true } },
  },
  argTypes: {
    open: { control: 'boolean' },
    closeOnBackdropClick: { control: 'boolean' },
    closeOnEscape: { control: 'boolean' },
    showCloseButton: { control: 'boolean' },
  },
};

export default meta;
type Story = StoryObj<typeof Modal>;

// ── Controlled wrapper ────────────────────────────────────────────────────────

function ModalDemo({
  label = 'Open modal',
  ...props
}: Partial<React.ComponentProps<typeof Modal>> & { label?: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button onClick={() => setOpen(true)}>{label}</Button>
      <Modal open={open} onClose={() => setOpen(false)} {...props}>
        {props.children ?? <p>Modal body content goes here.</p>}
      </Modal>
    </>
  );
}

// ── Stories ───────────────────────────────────────────────────────────────────

export const Default: Story = {
  render: () => (
    <ModalDemo title="Confirm action" description="This action cannot be undone." label="Open modal">
      <p>Are you sure you want to continue?</p>
    </ModalDemo>
  ),
};

export const WithFooter: Story = {
  render: () => {
    function ModalWithFooter() {
      const [open, setOpen] = useState(false);
      return (
        <>
          <Button onClick={() => setOpen(true)}>Open with footer</Button>
          <Modal
            open={open}
            onClose={() => setOpen(false)}
            title="Delete group"
            description="This will permanently remove the group and all its data."
            footer={
              <div style={{ display: 'flex', gap: '0.5rem', justifyContent: 'flex-end' }}>
                <Button variant="secondary" onClick={() => setOpen(false)}>Cancel</Button>
                <Button variant="danger" onClick={() => setOpen(false)}>Delete</Button>
              </div>
            }
          >
            <p>Members will lose access immediately.</p>
          </Modal>
        </>
      );
    }
    return <ModalWithFooter />;
  },
};

export const NoBackdropClose: Story = {
  render: () => (
    <ModalDemo
      title="Required action"
      closeOnBackdropClick={false}
      label="Open (no backdrop close)"
    >
      <p>You must click the × button to close this modal.</p>
    </ModalDemo>
  ),
};

export const WithoutTitle: Story = {
  render: () => (
    <ModalDemo aria-label="Custom aria label modal" showCloseButton label="Open (no title)">
      <p>This modal has no visible title but provides an aria-label for screen readers.</p>
    </ModalDemo>
  ),
};

export const LargeContent: Story = {
  render: () => (
    <ModalDemo title="Terms of service" label="Open large modal">
      {Array.from({ length: 10 }).map((_, i) => (
        <p key={i}>
          Lorem ipsum dolor sit amet, consectetur adipiscing elit. Sed do eiusmod tempor incididunt
          ut labore et dolore magna aliqua.
        </p>
      ))}
    </ModalDemo>
  ),
};
