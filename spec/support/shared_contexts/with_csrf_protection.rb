# frozen_string_literal: true

# Forgery protection is disabled in the test environment (config/environments/test.rb).
# This context switches it on and provides helpers that behave like the frontend:
# take the CSRF token from the page's csrf-token meta tag and send it as X-CSRF-Token.
RSpec.shared_context 'with CSRF protection' do
  around do |example|
    ActionController::Base.allow_forgery_protection = true
    example.run
  ensure
    ActionController::Base.allow_forgery_protection = false
  end

  # Loads a page like the browser does and returns the token the page contains.
  def fetch_csrf_token(path = '/home')
    get path
    response.body[/<meta name="csrf-token" content="([^"]+)"/, 1]
  end

  def csrf_header(token = fetch_csrf_token)
    { 'X-CSRF-Token' => token }
  end

  # Signs in through the form like the frontend's sign in and returns the token of the
  # page loaded afterwards (Devise rotates it on sign in).
  def sign_in_with_csrf(user, password: 'testtest')
    post '/users/sign_in',
         params: { user: { login: user.name_abbreviation, password: password } },
         headers: csrf_header
    raise "sign in failed: #{response.status}" unless response.redirect?

    fetch_csrf_token('/mydb')
  end
end
