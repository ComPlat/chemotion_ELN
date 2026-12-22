# frozen_string_literal: true

RSpec.describe Chemotion::AdminUserAPI do
  let!(:admin) { create(:admin) }
  let!(:user) { create(:person) }

  before do
    allow_any_instance_of(WardenAuthentication).to receive(:current_user).and_return(admin)
  end

  describe 'PUT /api/v1/admin/users/:id (lock)' do
    let!(:token) { Usecases::Authentication::BuildToken.by_user(user) }

    it 'deactivates the account and ends its login tokens, also after the unlock period' do
      put "/api/v1/admin/users/#{user.id}", params: { enable: false }

      expect(user.reload).to have_attributes(account_active: false, login_token_version: 1, api_token_version: 1)
      expect(Usecases::Authentication::LoginToken.user_for(token)).to be_nil

      travel_to((Devise.unlock_in + 1.minute).from_now) do
        expect(user.reload.token_access_allowed?).to be false
        expect(user.active_for_authentication?).to be false
      end
    end

    it 'stays locked after the unlock period, also after a wrong password' do
      put "/api/v1/admin/users/#{user.id}", params: { enable: false }

      travel_to((Devise.unlock_in + 1.minute).from_now) do
        # Devise's check of a sign in attempt with a wrong password
        expect(user.reload.valid_for_authentication? { false }).to be false
        expect(user.reload).to have_attributes(account_active: false, deactivated_by_lock: true)
        expect(user.locked_at).to be_present
        expect(user.access_locked?).to be true

        get "/api/v1/admin/users/#{user.id}"
        body = response.parsed_body
        expect(body.fetch('user', body)['locked_at']).to be_present
      end

      put "/api/v1/admin/users/#{user.id}", params: { enable: true }
      expect(user.reload).to have_attributes(account_active: true, locked_at: nil, deactivated_by_lock: false)
    end

    it 'keeps the lock of an account that was inactive before, after the unlock period' do
      user.update!(account_active: false)
      put "/api/v1/admin/users/#{user.id}", params: { enable: false }

      travel_to((Devise.unlock_in + 1.minute).from_now) do
        expect(user.reload.valid_for_authentication? { false }).to be false
        expect(user.reload).to have_attributes(locked_by_admin: true, deactivated_by_lock: false)
        expect(user.locked_at).to be_present
        expect(user.access_locked?).to be true
      end

      put "/api/v1/admin/users/#{user.id}", params: { enable: true }
      expect(user.reload).to have_attributes(locked_by_admin: false, locked_at: nil, account_active: false)
    end

    it 'keeps the account locked when it is set active again without the unlock' do
      put "/api/v1/admin/users/#{user.id}", params: { enable: false }
      put "/api/v1/admin/users/#{user.id}", params: { account_active: true }

      expect(user.reload).to have_attributes(account_active: true, locked_by_admin: true)
      expect(user.locked_at).to be_present
      expect(user.token_access_allowed?).to be false
      fresh_token = Usecases::Authentication::BuildToken.by_user(user)
      expect(Usecases::Authentication::LoginToken.user_for(fresh_token)).to be_nil
      expect(user.valid_for_authentication? { true }).to be false
    end

    it 'shows the lock of an administrator in the user' do
      put "/api/v1/admin/users/#{user.id}", params: { enable: false }

      body = response.parsed_body.fetch('user', response.parsed_body)
      expect(body).to include('locked_by_admin' => true)
      expect(body['locked_at']).to be_present

      put "/api/v1/admin/users/#{user.id}", params: { enable: true }

      body = response.parsed_body.fetch('user', response.parsed_body)
      expect(body).to include('locked_by_admin' => false, 'locked_at' => nil)
    end

    it 'reactivates the account when it is unlocked' do
      put "/api/v1/admin/users/#{user.id}", params: { enable: false }
      put "/api/v1/admin/users/#{user.id}", params: { enable: true }

      expect(user.reload).to have_attributes(account_active: true, locked_at: nil, deactivated_by_lock: false)
    end

    it 'keeps an account that was inactive before the lock inactive after the unlock' do
      user.update!(account_active: false)

      put "/api/v1/admin/users/#{user.id}", params: { enable: false }
      put "/api/v1/admin/users/#{user.id}", params: { enable: true }

      expect(user.reload).to have_attributes(account_active: false, locked_at: nil)
    end

    it 'takes effect also for an account with validation errors' do
      user.update_columns(email: 'not-an-email') # rubocop:disable Rails/SkipsModelValidations
      expect(user.reload).not_to be_valid

      put "/api/v1/admin/users/#{user.id}", params: { enable: false }

      expect(user.reload).to have_attributes(account_active: false, login_token_version: 1, api_token_version: 1)
      expect(user.access_locked?).to be true
    end
  end

  describe 'POST /api/v1/admin/users/restoreAccount' do
    it 'restores the account and ends the login tokens issued before' do
      user.destroy
      versions = User.with_deleted.find(user.id).slice(:login_token_version, :api_token_version).values

      post '/api/v1/admin/users/restoreAccount', params: { id: user.id }

      restored = User.find(user.id)
      expect(restored.slice(:login_token_version, :api_token_version).values).to eq(versions.map { |v| v + 1 })
    end
  end

  describe 'GET /api/v1/admin/users' do
    it 'lists the users without resolving their AI flags', :aggregate_failures do
      allow(Matrice).to receive(:ai_features_for).and_call_original

      get '/api/v1/admin/users'

      expect(response).to have_http_status(:ok)
      expect(parsed_json_response['users'].pluck('id')).to include(admin.id, user.id)
      expect(parsed_json_response['users'].flat_map(&:keys)).not_to include('labimotion_ai')
      expect(Matrice).not_to have_received(:ai_features_for)
    end
  end

  describe 'PUT /api/v1/admin/users/:id/resetPassword' do
    context 'when sending reset instructions (random=false)' do
      it 'returns success and the user email when the mail is delivered' do
        expect_any_instance_of(User).to receive(:send_reset_password_instructions).and_return(true)

        put "/api/v1/admin/users/#{user.id}/resetPassword", params: { random: false }

        expect(response).to have_http_status(:ok)
        expect(parsed_json_response['rp']).to be_truthy
        expect(parsed_json_response['email']).to eq(user.email)
      end

      it 'returns success when SMTP cleanup raises Net::ReadTimeout after delivery' do
        expect_any_instance_of(User).to receive(:send_reset_password_instructions).and_raise(Net::ReadTimeout)

        put "/api/v1/admin/users/#{user.id}/resetPassword", params: { random: false }

        expect(response).to have_http_status(:ok)
        expect(parsed_json_response['rp']).to be_truthy
        expect(parsed_json_response['email']).to eq(user.email)
      end

      xit 'lets unrelated mail-delivery errors propagate' do
        expect_any_instance_of(User).to receive(:send_reset_password_instructions)
          .and_raise(Net::SMTPAuthenticationError, 'bad credentials')

        put "/api/v1/admin/users/#{user.id}/resetPassword", params: { random: false }

        expect(response).not_to have_http_status(:ok)
      end
    end
  end

  describe 'DELETE /api/v1/admin/users/:id' do
    it 'destroys a user with no admin relationships' do
      delete "/api/v1/admin/users/#{user.id}"

      expect(response).to have_http_status(:no_content)
      expect(User.unscoped.find(user.id)).to be_deleted
    end

    # Regression: Person#users_admins is dependent: :destroy, so deleting the sole admin
    # of a group used to silently orphan it. Person#before_destroy now blocks this.
    it 'refuses to destroy the sole admin of a group with 422', :aggregate_failures do
      group = create(:group, admins: [user], users: [user])

      delete "/api/v1/admin/users/#{user.id}"

      expect(response).to have_http_status(:unprocessable_entity)
      expect(parsed_json_response['error']).to include(group.name)
      expect(User.unscoped.find(user.id)).not_to be_deleted
      expect(group.reload.admins).to include(user)
    end
  end
end
