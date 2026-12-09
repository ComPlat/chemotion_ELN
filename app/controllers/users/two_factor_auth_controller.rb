# frozen_string_literal: true

module Users
  # Pages behind the two-factor mail links (see OtpWebToken).
  #
  # Enabling: GET request_enable shows the QR code, POST verify checks a code and
  # switches 2FA on. Disabling: GET request_disable only asks for confirmation,
  # POST disable switches 2FA off. Each pair accepts only tokens issued for it.
  class TwoFactorAuthController < ApplicationController
    before_action -> { decode_jwt(OtpWebToken::ENABLE) }, only: %i[request_enable verify]
    # An enable link is used once: after 2FA is on it no longer shows the secret.
    before_action -> { render_token_error('error_message_already_enabled') if @user.otp_required_for_login },
                  only: %i[request_enable verify]
    before_action -> { decode_jwt(OtpWebToken::DISABLE) }, only: %i[request_disable disable]
    skip_before_action :authenticate_user!
    layout 'two_factor_auth'

    def request_enable
      @qr_code_svg = @user.generate_qr_code
      render :request_enable
    end

    def request_disable
      render :request_disable
    end

    def disable
      @user.otp_required_for_login = false
      @user.save!
      @header = I18n.t('two_factor_auth_controller.request_disable.header')
      @message = I18n.t('two_factor_auth_controller.request_disable.message')
      render :request_result
    end

    def verify
      unless @user.check_otp(params[:code])
        @message = I18n.t('two_factor_auth_controller.verify.error_message')
        @qr_code_svg = @user.generate_qr_code
        return render :request_enable, status: :unprocessable_entity
      end

      @user.otp_required_for_login = true
      @user.save!
      @header = I18n.t('two_factor_auth_controller.verify.header')
      @message = I18n.t('two_factor_auth_controller.verify.message')
      render :request_result
    end

    private

    def decode_jwt(expected_action)
      payload = JsonWebToken.decode(params[:jwt], purpose: :two_factor_auth)
      @user = User.find_by(id: payload[:user_id]) if payload[:action] == expected_action
      render_token_error('error_message_wrong_token') if @user.blank?
    rescue Errors::ExpiredSignature
      render_token_error('error_message_expired_token')
    rescue Errors::DecodeError
      render_token_error('error_message_no_token')
    end

    def render_token_error(message_key)
      @header = I18n.t('two_factor_auth_controller.decode_jwt.error_header')
      @message = I18n.t("two_factor_auth_controller.decode_jwt.#{message_key}")
      render :request_result, status: :unauthorized
    end
  end
end
