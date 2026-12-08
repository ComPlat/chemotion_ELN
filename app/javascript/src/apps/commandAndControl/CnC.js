import React, { createRef } from 'react';
import RFB from '@novnc/novnc/lib/rfb';
import {
  Alert, Container, Row, Col, ListGroup
} from 'react-bootstrap';

import DeviceActions from 'src/stores/alt/actions/UserActions';
import DeviceStore from 'src/stores/alt/stores/UserStore';
import FocusNovnc from 'src/apps/commandAndControl/FocusNovnc';
import BaseNavigation from 'src/components/navigation/BaseNavigation';
import DeviceFetcher from 'src/fetchers/DeviceFetcher';
import UsersFetcher from 'src/fetchers/UsersFetcher';

// Timeout before disconnection when not focused
const TIME_DISCO = 180000;
// Timeout before bluring when focused and mouse has left the canvas
const TIME_BLUR = 55000;
// Interval to query connection counter
const TIME_CONN = 4000;
// Space kept below the remote display, in px
const SCREEN_BOTTOM_MARGIN = 16;
const SCREEN_MIN_HEIGHT = 200;
// Display options remembered in the browser
const PREFS_KEY = 'chemotion.remoteDisplay';
const DEFAULT_PREFS = { fitScreen: true, forceCursor: true };

const loadPrefs = () => {
  try {
    const stored = JSON.parse(window.localStorage.getItem(PREFS_KEY));
    return { ...DEFAULT_PREFS, ...(stored && typeof stored === 'object' ? stored : {}) };
  } catch (e) {
    return { ...DEFAULT_PREFS };
  }
};

const savePrefs = (prefs) => {
  try {
    window.localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
  } catch (e) {
    // storage unavailable: the options then only last for this page
  }
};

class CnC extends React.Component {
  constructor() {
    super();
    const prefs = loadPrefs();
    this.state = {
      devices: [],
      selected: {},
      showDeviceList: true,
      connected: false,
      isNotFocused: true,
      isForcedScreenResizing: prefs.fitScreen,
      forceCursor: prefs.forceCursor,
      watching: 0,
      using: 0,
      screenHeight: null,
      message: null,
    };

    // The RFB instance, timers and request counter are not render state
    this.rfb = null;
    this.autoBlur = null;
    this.autoDisconnect = null;
    this.connections = null;
    this.deviceRequest = 0;
    // RFB whose failure was already reported, so its disconnect adds no second message
    this.failureShownFor = null;
    this.canvasRef = createRef();

    this.UserStoreChange = this.UserStoreChange.bind(this);
    this.toggleDeviceList = this.toggleDeviceList.bind(this);
    this.connect = this.connect.bind(this);
    this.disconnect = this.disconnect.bind(this);
    this.autoDisconnectHandler = this.autoDisconnectHandler.bind(this);
    this.handleScreenSizeChanging = this.handleScreenSizeChanging.bind(this);
    this.handleFocus = this.handleFocus.bind(this);
    this.handleBlur = this.handleBlur.bind(this);
    this.handleForceScreenResizing = this.handleForceScreenResizing.bind(this);
    this.handleCursor = this.handleCursor.bind(this);
    this.handleMouseEnter = this.handleMouseEnter.bind(this);
    this.handleMouseLeave = this.handleMouseLeave.bind(this);
    this.refocus = this.refocus.bind(this);
    this.rescale = this.rescale.bind(this);
    this.clearTimers = this.clearTimers.bind(this);
    this.fetchConnections = this.fetchConnections.bind(this);
  }

  componentDidMount() {
    DeviceStore.listen(this.UserStoreChange);
    DeviceActions.fetchNoVNCDevices();
    window.addEventListener('resize', this.handleScreenSizeChanging);
    this.updateScreenHeight();
  }

  componentDidUpdate(prevProps, prevState) {
    // the message moves the screen down or up
    const { message } = this.state;
    if (Boolean(prevState.message) !== Boolean(message)) { this.updateScreenHeight(); }
  }

  componentWillUnmount() {
    DeviceStore.unlisten(this.UserStoreChange);
    window.removeEventListener('resize', this.handleScreenSizeChanging);
    this.disconnect();
  }

  handleFocus() {
    const { rfb } = this;
    if (!rfb) { return; }

    rfb.viewOnly = false;
    rfb.focus({ preventScroll: true });
    this.clearTimers();
    // hiding the device list widens the screen
    this.setState({ isNotFocused: false, showDeviceList: false }, this.rescale);
  }

  handleBlur() {
    const { rfb } = this;
    if (!rfb) { return; }

    rfb.viewOnly = true;
    this.clearTimers();
    this.autoDisconnect = setTimeout(this.autoDisconnectHandler, TIME_DISCO);
    this.setState({ isNotFocused: true, showDeviceList: true }, this.rescale);
  }

  handleScreenSizeChanging() {
    this.updateScreenHeight();
    this.rescale();
  }

  handleForceScreenResizing() {
    const { isForcedScreenResizing, forceCursor } = this.state;
    const fitScreen = !isForcedScreenResizing;
    savePrefs({ fitScreen, forceCursor });
    this.setState({ isForcedScreenResizing: fitScreen }, () => {
      if (this.rfb) { this.rfb.scaleViewport = fitScreen; }
      this.refocus();
    });
  }

  handleCursor() {
    const { isForcedScreenResizing, forceCursor } = this.state;
    savePrefs({ fitScreen: isForcedScreenResizing, forceCursor: !forceCursor });
    this.setState({ forceCursor: !forceCursor }, this.refocus);
  }

  handleMouseEnter() {
    const { isNotFocused } = this.state;
    if (!this.rfb || isNotFocused) { return; }
    this.clearTimers();
  }

  handleMouseLeave() {
    const { isNotFocused } = this.state;
    if (isNotFocused) { return; }
    this.clearTimers();
    this.autoBlur = setTimeout(this.handleBlur, TIME_BLUR);
  }

  // Disconnect events only count for the current RFB: a replaced one is closed on purpose
  handleDisconnect(rfb, event) {
    if (rfb !== this.rfb) { return; }

    const { selected } = this.state;
    this.stopSession();
    this.setState({ connected: false, isNotFocused: true, showDeviceList: true });
    if (!event.detail.clean && this.failureShownFor !== rfb) {
      this.showMessage('warning', `The connection to ${selected.name} was lost. Select the device to reconnect.`);
    }
  }

  handleSecurityFailure(rfb, event) {
    if (rfb !== this.rfb) { return; }

    const { selected } = this.state;
    const reason = event.detail.reason ? ` (${event.detail.reason})` : '';
    this.failureShownFor = rfb;
    this.showMessage(
      'danger',
      `${selected.name} refused the connection${reason}. Check the device's remote display settings.`
    );
  }

  handleCredentialsRequired(rfb) {
    if (rfb !== this.rfb) { return; }

    const { selected } = this.state;
    this.failureShownFor = rfb;
    this.showMessage(
      'danger',
      `${selected.name} asks for credentials that are not configured. Check the device's remote display settings.`
    );
    this.disconnect();
    this.setState({ connected: false });
  }

  // Give keyboard focus back to the remote display after a toolbar action, when in control
  refocus() {
    const { isNotFocused } = this.state;
    if (this.rfb && !isNotFocused) { this.rfb.focus({ preventScroll: true }); }
  }

  // Fit the display again after the available space changed
  rescale() {
    const { rfb } = this;
    const { isForcedScreenResizing } = this.state;
    if (!rfb || !isForcedScreenResizing) { return; }

    rfb.scaleViewport = false;
    rfb.scaleViewport = true;
  }

  // The screen fills the window below its top edge, so fitting scales both width and height
  updateScreenHeight() {
    const element = this.canvasRef.current;
    if (!element) { return; }

    const { top } = element.getBoundingClientRect();
    const screenHeight = Math.max(
      SCREEN_MIN_HEIGHT,
      Math.floor(window.innerHeight - top - SCREEN_BOTTOM_MARGIN)
    );
    const { screenHeight: current } = this.state;
    if (screenHeight !== current) { this.setState({ screenHeight }, this.rescale); }
  }

  showMessage(variant, text) {
    this.setState({ message: { variant, text } });
  }

  UserStoreChange(UserStoreState) {
    this.setState({ devices: UserStoreState.devices || [] });
  }

  clearTimers() {
    clearTimeout(this.autoBlur);
    clearTimeout(this.autoDisconnect);
    this.autoBlur = null;
    this.autoDisconnect = null;
  }

  stopSession() {
    this.clearTimers();
    clearInterval(this.connections);
    this.connections = null;
    this.rfb = null;
  }

  connect() {
    this.disconnect();
    const { selected, isForcedScreenResizing } = this.state;
    const { id, target, password } = selected;
    if (!this.canvasRef.current || !id || !target) {
      // The previous connection is closed and its disconnect event is ignored: reset the state here
      this.setState({
        connected: false,
        isNotFocused: true,
        showDeviceList: true,
        using: 0,
        watching: 0,
      });
      if (id && !target) { this.showMessage('warning', `${selected.name} has no remote display configured.`); }
      return;
    }

    const rfb = new RFB(
      this.canvasRef.current,
      target,
      {
        repeaterID: '',
        shared: true,
        credentials: { password },
      }
    );
    rfb.viewOnly = true;
    rfb.showDotCursor = true;
    // Clicks do not move the focus: the page would jump to the clicked position.
    // Focus is given explicitly with preventScroll (handleFocus, refocus).
    rfb.focusOnClick = false;
    rfb.scaleViewport = isForcedScreenResizing;

    rfb.addEventListener('connect', () => {
      if (rfb === this.rfb) { this.setState({ connected: true, message: null }); }
    });
    rfb.addEventListener('disconnect', (event) => this.handleDisconnect(rfb, event));
    rfb.addEventListener('securityfailure', (event) => this.handleSecurityFailure(rfb, event));
    rfb.addEventListener('credentialsrequired', () => this.handleCredentialsRequired(rfb));

    this.rfb = rfb;
    this.connections = setInterval(this.fetchConnections, TIME_CONN);
    // A display that is only watched is closed after a while, as after a blur
    this.autoDisconnect = setTimeout(this.autoDisconnectHandler, TIME_DISCO);
    this.setState({
      connected: false,
      isNotFocused: true,
      using: 0,
      watching: 0,
      message: null,
    });
  }

  fetchConnections() {
    const { selected, isNotFocused } = this.state;
    if (!this.rfb || !selected || !selected.id) { return; }

    DeviceFetcher.fetchCurrentConnection(selected, isNotFocused)
      .then((result) => {
        if (!this.rfb || !result) { return; }
        const { using, watching } = result;
        this.setState({ using, watching });
      });
  }

  autoDisconnectHandler() {
    const { selected } = this.state;
    this.disconnect();
    this.setState({ connected: false, isNotFocused: true, showDeviceList: true });
    this.showMessage(
      'info',
      `Disconnected from ${selected.name} after ${TIME_DISCO / 60000} minutes without focus. `
      + 'Select the device to reconnect.'
    );
  }

  disconnect() {
    const { rfb } = this;
    this.stopSession();
    if (rfb) { rfb.disconnect(); }
  }

  toggleDeviceList() {
    const { showDeviceList, isNotFocused } = this.state;

    // If the device is currently in focus, we want to call handleBlur
    // so that the device is blurred when the device list is toggled.
    if (!isNotFocused) {
      this.handleBlur();
    }
    this.setState({ showDeviceList: !showDeviceList }, this.rescale);
  }

  deviceClick(device) {
    // Only the latest click counts: an earlier, slower answer must not replace its connection
    this.deviceRequest += 1;
    const request = this.deviceRequest;

    UsersFetcher.fetchNoVNCDevices(device.id)
      .then((devices) => {
        if (request !== this.deviceRequest) { return; }

        const selected = devices[0];
        if (!selected) {
          this.showMessage('danger', `Could not load the remote display settings of ${device.name}. Try again later.`);
          return;
        }
        this.setState({ selected }, this.connect);
      });
  }

  renderDeviceList() {
    const { devices, connected, selected } = this.state;
    const sortedDevices = devices.slice().sort((a, b) => a.name.localeCompare(b.name));

    return (
      <ListGroup>
        {sortedDevices.map((device) => (
          <ListGroup.Item
            action
            key={`device${device.id}`}
            onClick={() => this.deviceClick(device)}
            active={selected.id === device.id}
          >
            <div className="d-flex align-items-center justify-content-between">
              {device.name}
              {selected.id === device.id && (
                <i className={`fa ${connected
                  ? 'fa-check-circle-o text-success'
                  : 'fa-times-circle-o text-danger'}`}
                />
              )}
            </div>
          </ListGroup.Item>
        ))}
      </ListGroup>
    );
  }

  render() {
    const {
      showDeviceList,
      isNotFocused,
      isForcedScreenResizing,
      connected,
      watching,
      using,
      forceCursor,
      screenHeight,
      message,
    } = this.state;

    const showList = showDeviceList && isNotFocused;

    return (
      <>
        <BaseNavigation toggleDeviceList={this.toggleDeviceList} />
        <Container fluid>
          <Row className="pt-3">
            {showList && (
              <Col xs={2}>
                <div className="d-flex gap-2 align-items-baseline">
                  <i className="fa fa-list" />
                  <span>Devices</span>
                </div>

                {this.renderDeviceList()}
              </Col>
            )}
            <Col xs={showList ? 10 : 12} className="d-flex flex-column gap-2">
              <FocusNovnc
                isNotFocused={isNotFocused}
                isForcedScreenResizing={isForcedScreenResizing}
                handleFocus={this.handleFocus}
                handleBlur={this.handleBlur}
                handleForceScreenResizing={this.handleForceScreenResizing}
                toggleDeviceList={this.toggleDeviceList}
                isDeviceListVisible={showList}
                connected={connected}
                watching={watching}
                using={using}
                forceCursor={forceCursor}
                handleCursor={this.handleCursor}
              />
              {message && (
                <Alert
                  variant={message.variant}
                  className="mb-0 py-2"
                  dismissible
                  onClose={() => this.setState({ message: null })}
                >
                  {message.text}
                </Alert>
              )}
              {/* noVNC stops mouse events on its canvas: refocus in the capture phase */}
              {/* eslint-disable-next-line jsx-a11y/no-static-element-interactions */}
              <div
                className={forceCursor ? 'force-mouse-pointer' : ''}
                ref={this.canvasRef}
                style={screenHeight ? { height: screenHeight } : undefined}
                onMouseDownCapture={this.refocus}
                onMouseEnter={this.handleMouseEnter}
                onMouseLeave={this.handleMouseLeave}
              />
            </Col>
          </Row>
        </Container>
      </>
    );
  }
}

export default CnC;
