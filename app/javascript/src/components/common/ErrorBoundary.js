import React from 'react';
import PropTypes from 'prop-types';
import { Alert, Button } from 'react-bootstrap';
import AppModal from 'src/components/common/AppModal';

// Keeps a render error in one panel (the element list, an element's detail) from unmounting
// the whole app. The error is logged and shown in the panel, which can be rendered again.
// Give the boundary a key (e.g. the element type and id) so it starts over for another element,
// or pass resetKeys: when any of them changes, a shown error is cleared.
// Around a dialog, pass onHide: the error is then shown in a dialog of its own, and closing it
// closes the dialog that failed. A dialog that stays mounted while closed can throw while closed
// too: pass its show as well, and the error dialog then follows it instead of coming back at once.
// A boundary catches only what its children throw: a host that builds a child's content in its own
// render passes a function as the child, which is then called inside the boundary.
// Where the panel notice does not fit (the top bar, the collapsed sidebar), pass compact.
const RenderFunction = ({ render }) => render();

RenderFunction.propTypes = {
  render: PropTypes.func.isRequired,
};

export default class ErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { error: null };
    this.reset = this.reset.bind(this);
    this.hide = this.hide.bind(this);
  }

  static getDerivedStateFromError(error) {
    return { error };
  }

  componentDidCatch(error, info) {
    console.error('A panel could not be displayed:', error, info?.componentStack);
  }

  componentDidUpdate(prevProps) {
    const { resetKeys, show } = this.props;
    const { error } = this.state;
    const reopened = show === true && prevProps.show === false;
    if (error && (reopened || resetKeys.some((key, index) => key !== prevProps.resetKeys[index]))) {
      this.reset();
    }
  }

  reset() {
    this.setState({ error: null });
  }

  hide() {
    const { onHide, show } = this.props;
    onHide();
    if (show === null) this.reset();
  }

  render() {
    const { error } = this.state;
    const {
      children, onHide, show, compact
    } = this.props;
    if (!error) return typeof children === 'function' ? <RenderFunction render={children} /> : children;

    const message = error.message || String(error);
    if (onHide) {
      return (
        <AppModal show={show !== false} onHide={this.hide} title="This dialog could not be displayed.">
          <p className="small text-muted mb-0">{message}</p>
        </AppModal>
      );
    }

    if (compact) {
      return (
        <Button
          variant="warning"
          size="sm"
          title={`This could not be displayed: ${message}. Click to try again.`}
          onClick={this.reset}
        >
          <i className="fa fa-exclamation-triangle" />
        </Button>
      );
    }

    return (
      <Alert variant="warning" className="m-3">
        <p className="mb-1">This panel could not be displayed.</p>
        <p className="small text-muted mb-2">{message}</p>
        <Button variant="outline-secondary" size="sm" onClick={this.reset}>
          Try again
        </Button>
      </Alert>
    );
  }
}

ErrorBoundary.propTypes = {
  children: PropTypes.oneOfType([PropTypes.node, PropTypes.func]),
  resetKeys: PropTypes.arrayOf(PropTypes.oneOfType([PropTypes.string, PropTypes.number])),
  onHide: PropTypes.func,
  show: PropTypes.bool,
  compact: PropTypes.bool,
};

ErrorBoundary.defaultProps = {
  children: null,
  resetKeys: [],
  onHide: null,
  show: null,
  compact: false,
};
