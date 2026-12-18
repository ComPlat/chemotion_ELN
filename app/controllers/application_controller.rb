class ApplicationController < ActionController::Base
  # Verify the CSRF token on every non-GET request, regardless of format.
  # Must be declared only once: a second protect_from_forgery call replaces the
  # verify_authenticity_token callback instead of adding another one.
  # prepend: true runs the check before authenticate_user! and Devise's own callbacks.
  protect_from_forgery with: :exception, prepend: true
  before_action :authenticate_user!

  before_action :configure_permitted_parameters, if: :devise_controller?

  rescue_from ActionController::InvalidAuthenticityToken, with: :invalid_authenticity_token

  protected

  def invalid_authenticity_token(exception)
    log_origin_mismatch
    raise exception unless request.format.json?

    render json: { error: 'invalid_authenticity_token' }, status: :unprocessable_entity
  end

  # The CSRF check also compares the browser's Origin header with the URL the
  # application sees, and refuses "Origin: null". Name the likely cause in the log:
  # a Referrer-Policy of no-referrer for "null", otherwise possibly a reverse proxy
  # that does not forward the original host and scheme.
  def log_origin_mismatch
    origin = request.origin
    return if origin.blank? || origin == request.base_url

    hint = if origin == 'null'
             'The browser sent Origin: null; a Referrer-Policy of no-referrer causes this.'
           else
             'Behind a reverse proxy, check that it forwards the Host (with port) and X-Forwarded-Proto headers.'
           end
    Rails.logger.warn(
      "CSRF check failed: Origin #{origin.inspect} does not match the request URL #{request.base_url.inspect}. #{hint}",
    )
  end

  def configure_permitted_parameters
    devise_parameter_sanitizer.permit(:sign_up, keys: [
      :email, :first_name, :last_name, :name_abbreviation, :provider, :uid,
      affiliations_attributes: [
        :country,
        :organization,
        :department,
        :group
      ],
    ])
    devise_parameter_sanitizer.permit(:sign_in) do |u|
      u.permit(:login, :password, :remember_me)
    end

    devise_parameter_sanitizer.permit(:account_update, keys: [
      :email
    ])
  end
end
