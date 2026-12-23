# frozen_string_literal: true

# Login tokens carry the version of their kind; bumping a version ends every token of
# that kind issued before. Browser tokens (sign in) and API tokens (POST
# /api/v1/public/token) are counted separately, so signing out in the browser keeps
# API tokens working. locked_by_admin marks an administrator's lock, which does not expire
# like a lock after failed sign in attempts; deactivated_by_lock records that such a lock
# deactivated the account, so unlocking reactivates only such accounts.
class AddTokenVersionsToUsers < ActiveRecord::Migration[6.1]
  def change
    change_table :users, bulk: true do |t|
      t.integer :login_token_version, default: 0, null: false
      t.integer :api_token_version, default: 0, null: false
      t.boolean :deactivated_by_lock, default: false, null: false
      t.boolean :locked_by_admin, default: false, null: false
    end
  end
end
