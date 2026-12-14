# frozen_string_literal: true

class ApplicationMailer < ActionMailer::Base
  default from: -> { AppConfig.get('devise.sender').presence || 'eln' }
end
