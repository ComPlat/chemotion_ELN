import React from 'react';
import PropTypes from 'prop-types';
import { Alert, Button } from 'react-bootstrap';

// Keeps a render error in one panel (the element list, an element's detail) from unmounting
// the whole app. The error is logged and shown in the panel, which can be rendered again.
// Give the boundary a key (e.g. the element type and id) so it starts over for another element,
// or pass resetKeys: when any of them changes, a shown error is cleared.
export default class ErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { error: null };
    this.reset = this.reset.bind(this);
  }

  static getDerivedStateFromError(error) {
    return { error };
  }

  componentDidCatch(error, info) {
    console.error('A panel could not be displayed:', error, info?.componentStack);
  }

  componentDidUpdate(prevProps) {
    const { resetKeys } = this.props;
    const { error } = this.state;
    if (error && resetKeys.some((key, index) => key !== prevProps.resetKeys[index])) {
      this.reset();
    }
  }

  reset() {
    this.setState({ error: null });
  }

  render() {
    const { error } = this.state;
    const { children } = this.props;
    if (!error) return children;

    return (
      <Alert variant="warning" className="m-3">
        <p className="mb-1">This panel could not be displayed.</p>
        <p className="small text-muted mb-2">{error.message || String(error)}</p>
        <Button variant="outline-secondary" size="sm" onClick={this.reset}>
          Try again
        </Button>
      </Alert>
    );
  }
}

ErrorBoundary.propTypes = {
  children: PropTypes.node,
  resetKeys: PropTypes.arrayOf(PropTypes.oneOfType([PropTypes.string, PropTypes.number])),
};

ErrorBoundary.defaultProps = {
  children: null,
  resetKeys: [],
};
