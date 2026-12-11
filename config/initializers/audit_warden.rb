# frozen_string_literal: true

# Audits a failed sign-in that Warden answers (POST /users/sign_in) as auth.login_failed; a wrong password in the
# JSON login never reaches Warden and is recorded by Users::SessionsController. Warden has already rewritten
# PATH_INFO here, so the requested path is opts[:attempted_path].
Warden::Manager.before_failure do |env, opts|
  request = ActionDispatch::Request.new(env)
  attempted = opts[:attempted_path].to_s.split('?').first.to_s.delete_suffix('.json')
  next unless request.post? && attempted == Rails.application.routes.url_helpers.user_session_path

  AuditEvent.record_failed_login(request.params.dig('user', 'login'))
end
