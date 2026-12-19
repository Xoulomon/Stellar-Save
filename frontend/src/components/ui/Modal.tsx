/**
 * Modal UI primitive — Issue #2201
 *
 * Re-exports the application Dialog component as a canonical ui/Modal primitive.
 * The underlying Dialog provides: focus trap (useFocusTrap), Escape-to-close,
 * backdrop-click-to-close, role="dialog" + aria-modal, and scroll lock.
 * All styling driven by --color-* and --radius-* design tokens; no inline styles.
 *
 * Usage:
 *   import { Modal } from '@/components/ui/Modal';
 *
 *   <Modal open={isOpen} onClose={() => setOpen(false)} title="Confirm">
 *     <p>Are you sure?</p>
 *   </Modal>
 */
export { Dialog as Modal } from '../Dialog';
export type { DialogProps as ModalProps } from '../Dialog';
