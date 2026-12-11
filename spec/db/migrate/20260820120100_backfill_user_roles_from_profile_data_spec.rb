# frozen_string_literal: true

require 'rails_helper'

load 'db/migrate/20260820120100_backfill_user_roles_from_profile_data.rb'

RSpec.describe 'migration 20260820120100: BackfillUserRolesFromProfileData' do # rubocop:disable RSpec/DescribeClass
  it 'refuses a rollback' do
    expect { BackfillUserRolesFromProfileData.new.down }.to raise_error(ActiveRecord::IrreversibleMigration)
  end
end
