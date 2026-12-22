class WardenAuthentication
  def initialize(env)
    @env = env
  end

  def warden
    @env['warden']
  end

  # The user of this browser's session, read without warden's callbacks: Devise's
  # activatable check would end the request by throwing. The API applies the same account
  # checks itself (see API#detect_current_user_from_session).
  def current_user
    warden.user(scope: :user, run_callbacks: false)
  end
end
