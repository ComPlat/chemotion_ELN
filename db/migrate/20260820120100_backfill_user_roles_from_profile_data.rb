# frozen_string_literal: true

# Moves the legacy role flags from profile.data into user_roles (UserRoleBackfill.from_profile_data! is idempotent).
class BackfillUserRolesFromProfileData < ActiveRecord::Migration[6.1]
  def up
    say_with_time('backfilling user_roles from profile.data role flags') do
      UserRoleBackfill.from_profile_data!
    end
  end

  def down
    # Roles are additive; reversing would destroy grants made after the
    # backfill.
    raise ActiveRecord::IrreversibleMigration
  end
end
