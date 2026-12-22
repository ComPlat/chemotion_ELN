# frozen_string_literal: true

require 'rails_helper'

RSpec.describe 'Account unlock' do
  let(:user) { create(:person) }

  # Devise routes unlocks only for the :email unlock strategy; locks here lift after unlock_in
  # (:time) or through the administration
  it 'has no unlock routes' do
    %w[/users/unlock/new /users/unlock].each do |path|
      expect { Rails.application.routes.recognize_path(path) }.to raise_error(ActionController::RoutingError)
    end
    expect { Rails.application.routes.recognize_path('/users/unlock', method: :post) }
      .to raise_error(ActionController::RoutingError)
  end

  context 'when an administrator locked the account' do
    before { user.lock_by_admin! }

    it 'keeps the lock when Devise unlocks with an unlock token' do
      raw, encoded = Devise.token_generator.generate(User, :unlock_token)
      user.update_column(:unlock_token, encoded) # rubocop:disable Rails/SkipsModelValidations

      User.unlock_access_by_token(raw)

      expect(user.reload.locked_at).to be_present
      expect(user.access_locked?).to be true
    end

    it 'keeps the lock when Devise unlocks the account' do
      expect(user.reload.unlock_access!).to be false

      expect(user.reload.locked_at).to be_present
      expect(user.access_locked?).to be true
    end

    it 'keeps the account locked when locked_at was cleared' do
      user.update_column(:locked_at, nil) # rubocop:disable Rails/SkipsModelValidations

      expect(user.reload.access_locked?).to be true
      expect(user.active_for_authentication?).to be false
    end

    it 'is lifted by the administrator' do
      user.reload.unlock_by_admin!

      expect(user.reload).to have_attributes(locked_by_admin: false, locked_at: nil, account_active: true)
      expect(user.access_locked?).to be false
    end
  end
end
