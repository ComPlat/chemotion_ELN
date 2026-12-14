# frozen_string_literal: true

require 'capybara/selenium/driver'

# Capybara 3.40.0 resets Chrome sessions with Storage.clearDataForOrigin(origin: '*'), which Chrome
# 158 rejects (teamcapybara/capybara#2865). This clears cookies and the app origin's storage instead;
# the guard below skips it from Capybara 3.40.1 on.
module CapybaraChromeStorageReset
  def execute_cdp(cmd, params = {})
    return super unless cmd == 'Storage.clearDataForOrigin' && params[:origin] == '*'

    super('Network.clearBrowserCookies')
    other_types = params[:storageTypes].to_s.split(',') - ['cookies']
    origin = Capybara.current_session.server&.base_url
    return if other_types.empty? || origin.nil?

    super('Storage.clearDataForOrigin', origin: origin, storageTypes: other_types.join(','))
  end
end

if Gem::Version.new(Capybara::VERSION) <= Gem::Version.new('3.40.0')
  Capybara::Selenium::Driver::ChromeDriver.prepend(CapybaraChromeStorageReset)
end
