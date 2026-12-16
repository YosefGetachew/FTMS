import { useEffect, useRef, useState } from 'react';
import './Feedback.css';

/*
 * App-wide feedback: toasts plus confirm and prompt dialogs.
 * These replace the browser's alert(), confirm() and prompt() pop-ups.
 *
 *   notify('Saved', 'success')
 *   if (!(await confirmDialog('Delete this user?', { danger: true }))) return;
 *   const reason = await promptDialog('Enter rejection reason');  // null on cancel
 *
 * <FeedbackHost /> must be mounted once (see index.js).
 */

let listener = null;
let pending = [];
let nextId = 1;

const emit = (event) => {
  if (listener) {
    listener(event);
  } else {
    pending.push(event);
  }
};

const guessTone = (message) => {
  const text = String(message || '').toLowerCase();

  if (/(fail|error|could not|couldn't|unable|denied|invalid)/.test(text)) {
    return 'error';
  }

  if (/(success|saved|added|created|updated|deleted|approved|sent)/.test(text)) {
    return 'success';
  }

  return 'warning';
};

export const notify = (message, tone) => {
  emit({
    kind: 'toast',
    id: nextId++,
    message: String(message ?? ''),
    tone: tone || guessTone(message),
  });
};

export const confirmDialog = (message, options = {}) =>
  new Promise((resolve) => {
    emit({
      kind: 'confirm',
      id: nextId++,
      message,
      title: options.title || 'Please confirm',
      confirmLabel: options.confirmLabel || 'Confirm',
      cancelLabel: options.cancelLabel || 'Cancel',
      danger: Boolean(options.danger),
      resolve,
    });
  });

export const promptDialog = (message, options = {}) =>
  new Promise((resolve) => {
    emit({
      kind: 'prompt',
      id: nextId++,
      message,
      title: options.title || 'Add a note',
      confirmLabel: options.confirmLabel || 'Submit',
      cancelLabel: options.cancelLabel || 'Cancel',
      inputType: options.inputType || 'textarea',
      required: Boolean(options.required),
      defaultValue: options.defaultValue || '',
      resolve,
    });
  });

const TOAST_DURATION = { success: 4000, warning: 6000, error: 8000, info: 5000 };

function Dialog({ dialog, onClose }) {
  const [value, setValue] = useState(dialog.defaultValue || '');
  const [touched, setTouched] = useState(false);
  const inputRef = useRef(null);
  const confirmRef = useRef(null);
  const cancelRef = useRef(null);
  const isPrompt = dialog.kind === 'prompt';
  const missing = isPrompt && dialog.required && !value.trim();

  useEffect(() => {
    const previous = document.activeElement;
    const target = isPrompt
      ? inputRef.current
      : dialog.danger
        ? cancelRef.current
        : confirmRef.current;

    target?.focus();

    return () => {
      if (previous && typeof previous.focus === 'function') {
        previous.focus();
      }
    };
  }, [dialog, isPrompt]);

  const cancel = () => onClose(isPrompt ? null : false);

  const submit = (event) => {
    event?.preventDefault();

    if (missing) {
      setTouched(true);
      inputRef.current?.focus();
      return;
    }

    onClose(isPrompt ? value : true);
  };

  const handleKeyDown = (event) => {
    if (event.key === 'Escape') {
      event.stopPropagation();
      cancel();
      return;
    }

    if (event.key === 'Tab') {
      const focusable = event.currentTarget.querySelectorAll(
        'button, input, textarea'
      );
      const first = focusable[0];
      const last = focusable[focusable.length - 1];

      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    }
  };

  const titleId = `ftms-dialog-title-${dialog.id}`;
  const messageId = `ftms-dialog-message-${dialog.id}`;
  const inputId = `ftms-dialog-input-${dialog.id}`;
  const errorId = `ftms-dialog-error-${dialog.id}`;

  return (
    <div className="ftms-dialog-backdrop" onMouseDown={cancel}>
      <form
        className={`ftms-dialog ${dialog.danger ? 'is-danger' : ''}`}
        role="alertdialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={messageId}
        onMouseDown={(event) => event.stopPropagation()}
        onKeyDown={handleKeyDown}
        onSubmit={submit}
        noValidate
      >
        <h2 id={titleId} className="ftms-dialog-title">
          {dialog.title}
        </h2>

        {isPrompt ? (
          <label id={messageId} htmlFor={inputId} className="ftms-dialog-message">
            {dialog.message}
          </label>
        ) : (
          <p id={messageId} className="ftms-dialog-message">
            {dialog.message}
          </p>
        )}

        {isPrompt &&
          (dialog.inputType === 'textarea' ? (
            <textarea
              id={inputId}
              ref={inputRef}
              rows={4}
              value={value}
              aria-required={dialog.required || undefined}
              aria-invalid={touched && missing ? true : undefined}
              aria-describedby={touched && missing ? errorId : undefined}
              onChange={(event) => setValue(event.target.value)}
            />
          ) : (
            <input
              id={inputId}
              ref={inputRef}
              type={dialog.inputType}
              value={value}
              autoComplete={dialog.inputType === 'password' ? 'new-password' : 'off'}
              aria-required={dialog.required || undefined}
              aria-invalid={touched && missing ? true : undefined}
              aria-describedby={touched && missing ? errorId : undefined}
              onChange={(event) => setValue(event.target.value)}
            />
          ))}

        {touched && missing && (
          <p id={errorId} className="ftms-field-error" role="alert">
            This field is required.
          </p>
        )}

        <div className="ftms-dialog-actions">
          <button
            type="button"
            ref={cancelRef}
            className="ftms-dialog-btn ftms-dialog-btn-secondary"
            onClick={cancel}
          >
            {dialog.cancelLabel}
          </button>
          <button
            type="submit"
            ref={confirmRef}
            className={`ftms-dialog-btn ${
              dialog.danger ? 'ftms-dialog-btn-danger' : 'ftms-dialog-btn-primary'
            }`}
          >
            {dialog.confirmLabel}
          </button>
        </div>
      </form>
    </div>
  );
}

export function FeedbackHost() {
  const [toasts, setToasts] = useState([]);
  const [dialogs, setDialogs] = useState([]);

  useEffect(() => {
    const handle = (event) => {
      if (event.kind === 'toast') {
        setToasts((current) => [...current.slice(-3), event]);
        window.setTimeout(() => {
          setToasts((current) => current.filter((toast) => toast.id !== event.id));
        }, TOAST_DURATION[event.tone] || 5000);
      } else {
        setDialogs((current) => [...current, event]);
      }
    };

    listener = handle;
    const queued = pending;
    pending = [];
    queued.forEach(handle);

    return () => {
      if (listener === handle) listener = null;
    };
  }, []);

  const dismissToast = (id) =>
    setToasts((current) => current.filter((toast) => toast.id !== id));

  const activeDialog = dialogs[0];

  const closeDialog = (result) => {
    activeDialog.resolve(result);
    setDialogs((current) => current.slice(1));
  };

  return (
    <>
      <div className="ftms-toast-region" aria-live="polite" aria-relevant="additions">
        {toasts.map((toast) => (
          <div
            key={toast.id}
            className={`ftms-toast ftms-toast-${toast.tone}`}
            role={toast.tone === 'error' ? 'alert' : 'status'}
          >
            <span className="ftms-toast-message">{toast.message}</span>
            <button
              type="button"
              className="ftms-toast-close"
              aria-label="Dismiss message"
              onClick={() => dismissToast(toast.id)}
            >
              ×
            </button>
          </div>
        ))}
      </div>

      {activeDialog && (
        <Dialog key={activeDialog.id} dialog={activeDialog} onClose={closeDialog} />
      )}
    </>
  );
}
