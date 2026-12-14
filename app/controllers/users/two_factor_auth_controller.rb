# frozen_string_literal: true

module Users
  class TwoFactorAuthController < ApplicationController
    before_action :decode_jwt, only: %i[request_enable request_disable disable verify]
    before_action :require_enable_token, only: %i[request_enable verify]
    before_action :require_disable_token, only: %i[request_disable disable]
    skip_before_action :authenticate_user!
    layout 'two_factor_auth'

    def request_enable
      @qr_code_svg = @user.generate_qr_code
      render :request_enable
    end

    # GET shows a confirmation; disabling happens on POST (#disable).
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
      if @user.check_otp(params[:code])
        @user.otp_required_for_login = true
        @user.save!
        @header = I18n.t('two_factor_auth_controller.verify.header')
        @message = I18n.t('two_factor_auth_controller.verify.message')
      else
        @message = I18n.t('two_factor_auth_controller.verify.error_message')
        return :request_enable
      end
      render :request_result
    end

    private

    # Each endpoint accepts only the token for its own action. Rendering here stops the request.
    def require_enable_token
      require_token_action(OtpWebToken::ENABLE_ACTION)
    end

    def require_disable_token
      require_token_action(OtpWebToken::DISABLE_ACTION)
    end

    def require_token_action(expected)
      return if @payload && @payload[:action] == expected

      reject_token('two_factor_auth_controller.decode_jwt.error_message_wrong_token')
    end

    def reject_token(message_key)
      @header = I18n.t('two_factor_auth_controller.decode_jwt.error_header')
      @message = I18n.t(message_key)
      render :request_result, status: :unauthorized
    end

    def decode_jwt
      @payload = JsonWebToken.decode(params[:jwt], purpose: :two_factor_auth)
      @user = User.find_by(id: @payload[:user_id])
      reject_token('two_factor_auth_controller.decode_jwt.error_message_wrong_token') if @user.blank?
    rescue Errors::ExpiredSignature
      reject_token('two_factor_auth_controller.decode_jwt.error_message_expired_token')
    rescue Errors::DecodeError
      reject_token('two_factor_auth_controller.decode_jwt.error_message_no_token')
    end
  end
end
