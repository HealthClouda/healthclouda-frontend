import { describe, it, expect, afterEach, vi } from 'vitest';
import { render, cleanup, fireEvent } from '@testing-library/react';
import { useState } from 'react';
import { Modal } from './Modal';
import { SlidePanel } from './SlidePanel';

afterEach(cleanup);

/**
 * w5-b6 walk (23 Nov): a confirm dialog opened from inside a `space-y-4`
 * wrapper took that wrapper's 16px bottom margin, so its dimmed backdrop
 * stopped short of the window bottom. Same cause as SlidePanel; same fix.
 */
describe('Modal renders outside the page layout', () => {
  it('is not inside the wrapper it was opened from', () => {
    const { getByTestId } = render(
      <div data-testid="wrap" className="space-y-4">
        <p>page content</p>
        <Modal open onClose={() => {}} title="Suspend user">body</Modal>
      </div>,
    );
    expect(getByTestId('wrap').textContent).not.toContain('Suspend user');
    expect(document.body.textContent).toContain('Suspend user');
  });
});

/**
 * Review of #225: a confirm dialog opened from inside a panel (Reset password
 * in the user details panel). Both listened for Escape on window, so one press
 * closed the dialog AND the panel the admin was working in.
 */
describe('Escape in a dialog opened over a panel', () => {
  it('closes the dialog only', () => {
    const closePanel = vi.fn();
    const closeModal = vi.fn();
    render(
      <SlidePanel open onClose={closePanel} title="User details">
        <Modal open onClose={closeModal} title="Reset password">body</Modal>
      </SlidePanel>,
    );
    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(closeModal).toHaveBeenCalledTimes(1);
    expect(closePanel).not.toHaveBeenCalled();
  });
});

// FLAG-201: focus handling was nominal. Done when: Tab stays inside, focus goes
// back to the trigger on close, the page behind does not scroll, and the title
// and description ids are per dialog. Group 5 adds: a dialog with a text box
// puts the cursor in it.
describe('Modal focus and scroll (FLAG-201, group 5)', () => {
  it('puts focus in the first text box when there is one', () => {
    render(<Modal open onClose={() => {}} title="Reply"><label>Your reply<textarea /></label></Modal>);
    expect(document.activeElement?.tagName).toBe('TEXTAREA');
  });

  it('focuses the dialog itself when it has no text box', () => {
    render(<Modal open onClose={() => {}} title="Suspend user" />);
    expect(document.activeElement?.getAttribute('role')).toBe('dialog');
  });

  it('gives focus back to the button that opened it', () => {
    function Harness() {
      const [open, setOpen] = useState(false);
      return (<>
        <button onClick={() => setOpen(true)}>Open it</button>
        <Modal open={open} onClose={() => setOpen(false)} title="T"><button>Inside</button></Modal>
      </>);
    }
    const { getByRole } = render(<Harness />);
    const trigger = getByRole('button', { name: 'Open it' });
    trigger.focus();
    fireEvent.click(trigger);
    expect(trigger).not.toHaveFocus();
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(trigger).toHaveFocus();
  });

  it('keeps Tab and Shift+Tab inside the dialog', () => {
    const { getByRole } = render(<>
      <button>Behind</button>
      <Modal open onClose={() => {}} title="T"><button>First</button><button>Last</button></Modal>
    </>);
    const close = getByRole('button', { name: 'Close' });
    const last = getByRole('button', { name: 'Last' });
    last.focus();
    fireEvent.keyDown(last, { key: 'Tab' });
    expect(close).toHaveFocus();
    fireEvent.keyDown(close, { key: 'Tab', shiftKey: true });
    expect(last).toHaveFocus();
  });

  it('stops the page behind from scrolling while open, and gives scrolling back after', () => {
    const { rerender } = render(<Modal open onClose={() => {}} title="T" />);
    expect(document.body.style.overflow).toBe('hidden');
    rerender(<Modal open={false} onClose={() => {}} title="T" />);
    expect(document.body.style.overflow).toBe('');
  });

  it('two dialogs at once do not share title ids', () => {
    render(<><Modal open onClose={() => {}} title="One" description="d1" /><Modal open onClose={() => {}} title="Two" description="d2" /></>);
    const dialogs = document.querySelectorAll('[role="dialog"]');
    const a = dialogs[0].getAttribute('aria-labelledby');
    const b = dialogs[1].getAttribute('aria-labelledby');
    expect(a).not.toBe(b);
    expect(document.getElementById(a!)?.textContent).toBe('One');
    expect(document.getElementById(b!)?.textContent).toBe('Two');
    expect(document.getElementById(dialogs[1].getAttribute('aria-describedby')!)?.textContent).toBe('d2');
  });
});
