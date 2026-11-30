// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { useState } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {
  Button,
  ConfirmDialog,
  Field,
  Input,
  JsonViewer,
  ToastProvider,
  useToast,
} from '../src/components/ui/index.js';

afterEach(cleanup);

describe('accessible reusable controls', () => {
  it('associates form labels and errors and renders untrusted JSON as text', () => {
    render(
      <>
        <Field id="name" label="Agent name" error="A name is required">
          <Input />
        </Field>
        <JsonViewer value={{ text: '<img src=x onerror=alert(1)>' }} />
      </>,
    );
    expect(screen.getByLabelText('Agent name')).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByLabelText('Agent name')).toHaveAttribute('aria-describedby', 'name-error');
    expect(screen.getByLabelText('JSON data')).toHaveTextContent('<img src=x onerror=alert(1)>');
    expect(document.querySelector('img')).toBeNull();
  });

  it('focuses cancellation, preserves failed operations for retry, and restores trigger focus', async () => {
    let reject = true;
    function Example() {
      const [open, setOpen] = useState(false);
      return (
        <>
          <Button onClick={() => setOpen(true)}>Reset layout</Button>
          <ConfirmDialog
            open={open}
            onOpenChange={setOpen}
            title="Reset layout?"
            description="Restore panel preferences."
            confirmLabel="Confirm reset"
            onConfirm={() => {
              if (reject) throw new Error('failure');
            }}
          />
        </>
      );
    }
    render(<Example />);
    const user = userEvent.setup();
    const trigger = screen.getByRole('button', { name: 'Reset layout' });
    await user.click(trigger);
    const dialog = await screen.findByRole('alertdialog', { name: 'Reset layout?' });
    expect(within(dialog).getByRole('button', { name: 'Cancel' })).toHaveFocus();
    await user.click(within(dialog).getByRole('button', { name: 'Confirm reset' }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('could not be completed');
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    await user.click(trigger);
    const reopened = await screen.findByRole('alertdialog', { name: 'Reset layout?' });
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    reject = false;
    await user.click(within(reopened).getByRole('button', { name: 'Confirm reset' }));
    await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());
    expect(trigger).toHaveFocus();
  });

  it('announces notifications and supports explicit dismissal', async () => {
    function Example() {
      const { toast } = useToast();
      return <Button onClick={() => toast({ title: 'Saved', variant: 'success' })}>Notify</Button>;
    }
    render(
      <ToastProvider>
        <Example />
      </ToastProvider>,
    );
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Notify' }));
    expect(screen.getByRole('status', { name: 'Notifications' })).toHaveTextContent('Saved');
    await user.click(screen.getByRole('button', { name: 'Dismiss notification: Saved' }));
    expect(screen.queryByText('Saved')).not.toBeInTheDocument();
  });
});
