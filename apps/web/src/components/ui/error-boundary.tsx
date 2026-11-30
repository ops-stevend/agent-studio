import { Component, type ReactNode } from 'react';
import { Button } from './button';

export class ErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  override state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  override render() {
    if (this.state.failed)
      return (
        <main className="ui-error-state" role="alert">
          <h1>Something went wrong</h1>
          <p>The workspace could not be displayed. Retry or reload the application.</p>
          <div className="ui-dialog-actions">
            <Button onClick={() => this.setState({ failed: false })}>Try again</Button>
            <Button variant="secondary" onClick={() => window.location.reload()}>
              Reload application
            </Button>
          </div>
        </main>
      );
    return this.props.children;
  }
}
