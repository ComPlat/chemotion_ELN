class PagesController < ApplicationController
  skip_before_action :authenticate_user!, only: %i[home about]

  def home; end

  def docx; end

  def editor
    @editor_config = DocumentEditorConfig.new
  end

  def sfn_cb
    code = params[:code]
    sf_verifer = request.env.dig('action_dispatch.request.unsigned_session_cookie', 'omniauth.pkce.verifier')
    begin
      provider_authorize = Chemotion::ScifinderNService.provider_authorize(code, sf_verifer)
      sfc = ScifinderNCredential.find_by(created_by: current_user.id)
      ScifinderNCredential.create!(provider_authorize.merge(created_by: current_user.id)) if sfc.blank?
      sfc.update!(provider_authorize) if sfc.present?
      # After successfully obtaining and storing the SciFinder-n token,
      # redirect the user to close the popup window
      render "oauth/token_registration_success"
    rescue StandardError => e
      Rails.logger.error("SciFinder-n token registration failed: #{e.class}: #{e.message}")
      redirect_to '/500.html'
    end
  end
end
