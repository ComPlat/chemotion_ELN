# frozen_string_literal: true

module Users
  # A sign in of a different user on this browser starts from a fresh session.
  module SessionSwitch
    private

    # Signs out every scope and resets the session unless it already belongs to this user,
    # so nothing of an earlier session (Devise keys or others, such as RADAR export data)
    # carries over to the user about to be signed in, also after a scoped sign out left
    # such keys behind.
    #
    # @param user [User] the user about to be signed in
    # @return [void]
    def reset_session_for(user)
      return if warden.user(scope: :user, run_callbacks: false) == user

      # Devise's sign out also ends the previous user's remember-me (on every device):
      # intended, another user now signs in on this browser
      sign_out_all_scopes(false)
      reset_session
    end
  end
end
