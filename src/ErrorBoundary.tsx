import { Component, ReactNode } from "react";

/** A render error must not leave a white window: say what happened and offer a reload. The autosave is untouched. */
export default class ErrorBoundary extends Component<{ children: ReactNode }, { error?: Error }> {
  state: { error?: Error } = {};
  static getDerivedStateFromError(error: Error) {
    return { error };
  }
  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div style={{ padding: 24, font: "14px system-ui, sans-serif" }}>
        <h2>Something went wrong</h2>
        <p>{this.state.error.message}</p>
        <p>Your last autosave is kept. Reload to continue.</p>
        <button onClick={() => location.reload()}>Reload</button>
      </div>
    );
  }
}
