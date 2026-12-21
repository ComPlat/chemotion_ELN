/* eslint-disable react/prop-types, jsx-a11y/no-autofocus */
import React, {
  useState, useCallback, useContext, useEffect
} from 'react';
import { observer } from 'mobx-react';
import { StoreContext } from 'src/stores/mobx/RootStore';
import { aviatorNavigationToApp, startRouteForRole } from 'src/utilities/routesUtils';

import * as uuid from 'uuid';
import {
  Alert,
  Button,
  Form,
  OverlayTrigger,
  Tooltip,
  Row,
  Col
} from 'react-bootstrap';

import { OtpInput } from 'src/components/common/OtpInput';
import { useFormValues, submitAsForm } from 'src/utilities/FormHelper';

function omniauthLabel(icon, name) {
  if (icon) {
    return (
      <img src={`/images/providers/${icon}`} alt={name} title={name} />
    );
  }
  return name;
}

const handleLoginSubmit = async ({ form, url }) => {
  const response = await submitAsForm({
    url, form, prefix: 'user', method: 'POST'
  });
  // undefined after a network error; a body that is no JSON is read as empty
  if (!response) return { status: 0 };

  return {
    status: response.status,
    ...(await response.json().catch(() => ({})))
  };
};

const loginErrorMessage = (loginResult) => {
  // expired CSRF token
  if (loginResult.status === 422) return 'Your session has expired. Please reload the page and log in again.';

  return loginResult.message || loginResult.error || 'Login failed. Please try again later.';
};

const isOtpPrompt = (loginResult) => loginResult.status === 401 && loginResult.otp_required === true;

const applyLoginResult = (loginResult, userStore, rememberMe) => {
  userStore.setAuthToken(loginResult.token, { persist: !!rememberMe });
  userStore.setRole(loginResult.role);
  userStore.setLoginStatus('');
  userStore.setDeviseErrorMessages('');

  aviatorNavigationToApp(startRouteForRole(loginResult.role));
};

const LinksForDeviseForm = (currentRoute, extraRules, deviseMappings) =>
    (
    <>
      <hr />
      <div className="d-flex align-items-start flex-column">
        {currentRoute !== '/sign_in' && (
          <Button variant="neat" onClick={() => aviatorNavigationToApp('/sign_in')}>Sign in</Button>
        )}
        {currentRoute !== '/sign_up' && deviseMappings?.registerable && extraRules.signup_enabled && (
          <Button variant="neat" onClick={() => aviatorNavigationToApp('/sign_up')}>Sign up</Button>
        )}
        {!['/sign_up', '/password', '/edit_password'].includes(currentRoute) && deviseMappings?.recoverable
          && extraRules.db_login_enabled && (
          <Button variant="neat" onClick={() => aviatorNavigationToApp('/password')}>
            Forgot your password?
          </Button>
        )}
        {currentRoute !== '/new_confirmation' && deviseMappings?.confirmable && extraRules.signup_enabled && (
          <Button variant="neat" onClick={() => aviatorNavigationToApp('/new_confirmation')}>
            Didn&apos;t receive confirmation instructions?
          </Button>
        )}
        {currentRoute !== '/unlocks' && deviseMappings?.lockable && deviseMappings.unlock_strategy_enabled && (
          <Button variant="neat" onClick={() => aviatorNavigationToApp('/unlocks')}>
            Didn&apos;t receive unlock instructions?
          </Button>
        )}
        {
          <Button variant="neat" onClick={() => aviatorNavigationToApp('/home')}>Back</Button>
        }
      </div>
    </>
  );

const ExtendedSignInForm = observer(() => {
  const url = '/users/sign_in';
  const userStore = useContext(StoreContext).user;
  const { currentRoute, omniauthProviders, extraRules, deviseMappings } = userStore;
  const [form, setForm] = useFormValues({
    login: '',
    password: '',
    remember_me: false,
    otp_attempt: ''
  });
  const [showOtp, setShowOtp] = useState('');
  const [wrongOtp, setWrongOtp] = useState(false);
  const closeOtp = useCallback(() => setShowOtp(false), []);

  const handleSubmit = useCallback(async (e) => {
    e?.preventDefault();
    setForm('otp_attempt', '');
    const loginResult = await handleLoginSubmit({ form, url });
    if (loginResult.status === 200) {
      applyLoginResult(loginResult, userStore, form.remember_me);
    } else if (isOtpPrompt(loginResult)) {
      setShowOtp(true);
      setWrongOtp(loginResult.otp_wrong);
    } else {
      userStore.setLoginStatus('failed');
      userStore.setDeviseErrorMessages(loginErrorMessage(loginResult));
    }
  }, [form, setForm, userStore]);

  const omniauthButtons = Object.keys(omniauthProviders).length > 0 && Object.keys(omniauthProviders).map((key) => (
    <Button
      key={key}
      className="omniauth-btn"
      style={{ textAlign: 'left', marginRight: '10px' }}
      href={`/users/auth/${key}`}
    >
      Login with
      {' '}
      {omniauthLabel(omniauthProviders[key].icon, omniauthProviders[key].label || key)}
    </Button>
  ));

  return (
    <>
      {omniauthButtons.length !== 0 && <div className="mb-4">{omniauthButtons}</div>}
      {userStore?.deviseErrorMessages && (
        <Alert variant="warning">{userStore.deviseErrorMessages}</Alert>
      )}
      <h3 className="mb-3">Log in with registered account</h3>
      <OtpInput
        value={form.otp_attempt}
        onOtpChange={setForm}
        closeOtpModal={closeOtp}
        showOtpModal={showOtp}
        handleSubmit={handleSubmit}
        isWrongOtp={wrongOtp}
      />

      <Form className="mb-3" onSubmit={handleSubmit}>
        <Form.Group className="mb-3">
          <Form.Label column="lg">
            Email or name abbreviation (case-sensitive)
          </Form.Label>
          <Form.Control
            type="text"
            name="login"
            autoFocus
            value={form.login}
            onChange={setForm}
          />
        </Form.Group>

        <Form.Group className="mb-3">
          <Form.Label column="lg">Password</Form.Label>
          <Form.Control
            type="password"
            name="password"
            autoComplete="off"
            value={form.password}
            onChange={setForm}
          />
        </Form.Group>

        {deviseMappings?.rememberable && (
          <Form.Group className="mb-3">
            <Form.Check
              type="checkbox"
              name="remember_me"
              label="Remember me"
              checked={form.remember_me}
              onChange={setForm}
            />
          </Form.Group>
        )}

        <Button variant="primary" type="submit" className="mb-3">
          Log in
        </Button>
      </Form>
      {LinksForDeviseForm(currentRoute, extraRules, deviseMappings)}
    </>
  );
});

const SignInForm = () => {
  const [form, setForm] = useFormValues({
    login: '',
    password: '',
    otp_attempt: ''
  });
  const [showOtp, setShowOtp] = useState('');
  const [wrongOtp, setWrongOtp] = useState(false);
  const closeOtp = useCallback(() => setShowOtp(false), []);
  const url = '/users/sign_in';
  const userStore = useContext(StoreContext).user;

  const handleSubmit = useCallback(async (e) => {
    e?.preventDefault();
    setForm('otp_attempt', '');
    const loginResult = await handleLoginSubmit({ form, url });
    if (loginResult.status === 200) {
      applyLoginResult(loginResult, userStore, form.remember_me);
    } else if (isOtpPrompt(loginResult)) {
      setShowOtp(true);
      setWrongOtp(loginResult.otp_wrong);
    } else {
      // the /sign_in page shows the message
      userStore.setLoginStatus('failed');
      userStore.setDeviseErrorMessages(loginErrorMessage(loginResult));
      aviatorNavigationToApp('/sign_in');
    }
  }, [form, setForm, userStore]);

  return (
    <Form id="new_user" className="new_user" action="" acceptCharset="UTF-8" method="post" onSubmit={handleSubmit}>
      <OtpInput
        value={form.otp_attempt}
        onOtpChange={setForm}
        closeOtpModal={closeOtp}
        showOtpModal={showOtp}
        handleSubmit={handleSubmit}
        isWrongOtp={wrongOtp}
      />
      <input name="utf8" value="✓" type="hidden" />

      <Row className="g-1 align-items-center">
        <Col xs="auto">
          <OverlayTrigger
            placement="left"
            overlay={(
              <Tooltip id="login_tooltip">
                Log in with email or name abbreviation (case-senstive)
              </Tooltip>
            )}
          >
            <Form.Group>
              <Form.Control
                id="user_login"
                type="text"
                placeholder="Email or name abbreviation"
                name="login"
                value={form.login}
                onChange={setForm}
                className=" mr-sm-2"
              />
            </Form.Group>
          </OverlayTrigger>
        </Col>
        <Col xs="auto">
          <Form.Group>
            <Form.Control
              id="user_password"
              type="password"
              name="password"
              value={form.password}
              onChange={setForm}
              placeholder="password"
              className=" mr-sm-2"
            />
          </Form.Group>
        </Col>
        <Col xs="auto">
          <Button type="submit" size="sm" variant="primary">
            <i className="fa fa-sign-in" />
          </Button>
        </Col>
      </Row>
    </Form>
  );
};

const NewSession = () => {
  const { userStore } = useContext(StoreContext);
  const { omniauthProviders, extraRules } = userStore;

  // the login buttons and the tenant's login rules; until they arrive the store's defaults apply
  useEffect(() => {
    userStore.fetchOmniauthProviders();
  }, [userStore]);

  const items = Object.keys(omniauthProviders).length > 0 && Object.keys(omniauthProviders).map((key) => (
    <Button
      key={uuid.v4()}
      className="omniauth-btn"
      style={{ textAlign: 'left', marginRight: '10px' }}
      href={`/users/auth/${key}`}
    >
      Login with
      {' '}
      {omniauthLabel(omniauthProviders[key].icon, omniauthProviders[key].label || key)}
    </Button>
  ));

  // The /sign_in page keeps the password form even with devise.db_login_enabled off, so an admin can still log in.
  const showSignIn = extraRules.db_login_enabled;
  const showSignUp = extraRules.signup_enabled;

  return (
    <Row className="g-3 align-items-center">
      {items.length !== 0 && <Col xs="auto">{items}</Col>}
      {showSignIn && (
        <Col xs="auto">
          <SignInForm />
        </Col>
      )}
      {showSignUp && (
        <Col xs="auto">
          <a href="/sign_up">
            or Sign Up
          </a>
        </Col>
      )}
    </Row>
  );
};

export default observer(NewSession);

export {
  ExtendedSignInForm, LinksForDeviseForm, handleLoginSubmit, loginErrorMessage
};
