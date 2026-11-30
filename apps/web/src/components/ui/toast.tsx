import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { Button } from './button';

export interface ToastMessage {
  title: string;
  description?: string;
  variant?: 'success' | 'error' | 'info';
}
const ToastContext = createContext<{ toast: (message: ToastMessage) => void } | null>(null);

export function ToastProvider({ children }: { children: ReactNode }) {
  const nextId = useRef(0);
  const [messages, setMessages] = useState<(ToastMessage & { id: number })[]>([]);
  const toast = useCallback((message: ToastMessage) => {
    const id = ++nextId.current;
    setMessages((current) => [...current.slice(-4), { ...message, id }]);
  }, []);
  const context = useMemo(() => ({ toast }), [toast]);
  return (
    <ToastContext.Provider value={context}>
      {children}
      <div
        className="ui-toasts"
        role="status"
        aria-live="polite"
        aria-relevant="additions"
        aria-label="Notifications"
      >
        {messages.map((message) => (
          <div className={`ui-toast ui-toast-${message.variant ?? 'info'}`} key={message.id}>
            <div>
              <strong>{message.title}</strong>
              {message.description && <p>{message.description}</p>}
            </div>
            <Button
              variant="ghost"
              size="icon"
              aria-label={`Dismiss notification: ${message.title}`}
              onClick={() =>
                setMessages((current) => current.filter((item) => item.id !== message.id))
              }
            >
              ×
            </Button>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

// A component and its small context hook share a module to keep their contract together.
// eslint-disable-next-line react-refresh/only-export-components
export function useToast() {
  const context = useContext(ToastContext);
  if (!context) throw new Error('useToast must be used inside ToastProvider');
  return context;
}
