# frozen_string_literal: true

# == Schema Information
#
# Table name: users
#
#  id                        :integer          not null, primary key
#  account_active            :boolean
#  allocated_space           :bigint           default(0)
#  confirmation_sent_at      :datetime
#  confirmation_token        :string
#  confirmed_at              :datetime
#  consumed_timestep         :integer
#  counters                  :hstore           not null
#  current_sign_in_at        :datetime
#  current_sign_in_ip        :inet
#  deleted_at                :datetime
#  email                     :string           default(""), not null
#  encrypted_otp_secret      :string
#  encrypted_otp_secret_iv   :string
#  encrypted_otp_secret_salt :string
#  encrypted_password        :string           default(""), not null
#  failed_attempts           :integer          default(0), not null
#  first_name                :string           not null
#  last_name                 :string           not null
#  last_sign_in_at           :datetime
#  last_sign_in_ip           :inet
#  layout                    :hstore           not null
#  locked_at                 :datetime
#  matrix                    :integer          default(0)
#  name                      :string
#  name_abbreviation         :string(12)
#  otp_backup_codes          :string           is an Array
#  otp_required_for_login    :boolean
#  providers                 :jsonb
#  reaction_name_prefix      :string(3)        default("R")
#  remember_created_at       :datetime
#  reset_password_sent_at    :datetime
#  reset_password_token      :string
#  sign_in_count             :integer          default(0), not null
#  type                      :string           default("Person")
#  unconfirmed_email         :string
#  unlock_token              :string
#  used_space                :bigint           default(0)
#  created_at                :datetime         not null
#  updated_at                :datetime         not null
#  selected_device_id        :integer
#
# Indexes
#
#  index_users_on_confirmation_token    (confirmation_token) UNIQUE
#  index_users_on_deleted_at            (deleted_at)
#  index_users_on_email                 (email) UNIQUE
#  index_users_on_name_abbreviation     (name_abbreviation) UNIQUE WHERE (name_abbreviation IS NOT NULL)
#  index_users_on_reset_password_token  (reset_password_token) UNIQUE
#  index_users_on_unlock_token          (unlock_token) UNIQUE
#
require 'rails_helper'

RSpec.describe User do
  it_behaves_like 'acts_as_paranoid soft-deletable model'

  it { is_expected.to have_many(:vessels).through(:collections) }
  it { is_expected.to have_many(:created_vessels).class_name('Vessel').inverse_of(:creator).dependent(nil) }

  describe '#profile' do
    let(:user) { create(:person) }

    it 'keeps reading the original profile when legacy duplicates exist' do
      original = user.profile
      Profile.create!(user: user)
      original.update!(data: original.data.merge('bao' => [{ 'term_id' => 'BAO:0002094' }]))

      expect(described_class.find(user.id).profile.id).to eq(original.id)
      expect(described_class.find(user.id).profile.data.fetch('bao').first['term_id']).to eq('BAO:0002094')
    end

    it 'preserves unsaved user changes while creating a missing profile' do
      user.profile.destroy!
      user.reload
      user.first_name = 'Pending change'

      expect(user.profile).to be_persisted
      expect(user.first_name).to eq('Pending change')
      expect(user).to be_changed
    end

    it 'rechecks a cached missing profile before creating one' do
      user.profile.destroy!
      user.reload_profile
      existing = described_class.find(user.id).profile

      expect(user.profile.id).to eq(existing.id)
      expect(Profile.where(user_id: user.id).count).to eq(1)
    end
  end

  describe 'creation' do
    let(:user) { build(:user) }
    let(:person) { build(:person) }
    let(:group) { build(:group) }
    let!(:user_deleted) { create(:person, email: 'user_deleted@eln.edu', name_abbreviation: 'UD') }

    it 'is possible to create a valid user' do
      expect(user.valid?).to be true
    end

    it 'is possible to create a valid person' do
      expect(person.valid?).to be true
    end

    it 'is possible to create a valid group' do
      expect(group.valid?).to be true
    end

    it 'validates the presence of email' do
      expect(build(:user, email: '')).not_to be_valid
    end

    it 'validates the presence of first_name' do
      expect(build(:user, first_name: '')).not_to be_valid
    end

    it 'validates the presence of last_name' do
      expect(build(:user, last_name: '')).not_to be_valid
    end

    it 'validates the presence of name_abbreviation' do
      expect(build(:user, name_abbreviation: '')).not_to be_valid
    end

    it 'validates the uniqueness of name_abbreviation' do
      user.save!
      expect(build(:user, name_abbreviation: user.name_abbreviation)).not_to be_valid
    end

    it 'validates the length of name_abbreviation for user' do
      expect(build(:user, name_abbreviation: 'asd')).to be_valid
      expect(build(:user, name_abbreviation: 'asdf')).not_to be_valid
    end

    it 'validates the format of valid name_abbreviation for user' do
      expect(build(:user, name_abbreviation: 'a-d')).to be_valid
      expect(build(:user, name_abbreviation: 'a1d')).to be_valid
      expect(build(:user, name_abbreviation: 'as1')).to be_valid
    end

    it 'validates the format of invalid name_abbreviation for user' do
      expect(build(:user, name_abbreviation: 'as_')).not_to be_valid
      expect(build(:user, name_abbreviation: 'as-')).not_to be_valid
    end

    it 'validates the format of valid name_abbreviation for group' do
      expect(build(:group, name_abbreviation: 'a1-1d')).to be_valid
      expect(build(:group, name_abbreviation: 'a_0_a')).to be_valid
      expect(build(:group, name_abbreviation: 'asdf1')).to be_valid
    end

    it 'validates the format of invalid name_abbreviation for group' do
      expect(build(:group, name_abbreviation: 'asdf-')).not_to be_valid
      expect(build(:group, name_abbreviation: 'asdf_')).not_to be_valid
    end

    it 'validates the length of name_abbreviation for group' do
      expect(build(:group, name_abbreviation: 'asdfg')).to be_valid
      expect(build(:group, name_abbreviation: 'asdfgh')).not_to be_valid
    end

    it 'creates an All collection' do
      user.save!
      expect(user.collections.find_by(label: 'All', is_locked: true)).not_to be_nil
    end

    # The All collection backs the MyDB element paths, and config/routes.rb sends a Group session to
    # the command-and-control view for /mydb, so a group can never use one.
    it 'creates no All collection for a group' do
      group = create(:group)

      expect(group.collections.find_by(label: 'All')).to be_nil
    end

    it 'reset email after soft deletion' do
      user_deleted.destroy!
      expect(User.with_deleted.find_by(email: 'user_deleted@eln.edu')).to be_nil
      expect(User.only_deleted.where('email LIKE ?', "#{user_deleted.id}_%").where('email LIKE ?',
                                                                                   '%@deleted').present?).to be true
    end
  end

  describe 'try_find_by_name_abbreviation' do
    let!(:user) { create(:group, name_abbreviation: 'UzER') }
    let!(:user_lower) { create(:group, name_abbreviation: 'UZZEr') }
    let!(:user_upper) { create(:group, name_abbreviation: 'UZZER') }

    it 'finds a user by name_abbreviation' do
      expect(User.try_find_by_name_abbreviation(user_upper.name_abbreviation)).to eq user_upper
      expect(User.try_find_by_name_abbreviation(user.name_abbreviation)).to eq user
    end

    it 'finds a user by name_abbreviation with different case' do
      expect(User.try_find_by_name_abbreviation(user.name_abbreviation.upcase)).to eq user
    end

    it 'can not find a uniq user by name_abbreviation with different case' do
      expect(User.try_find_by_name_abbreviation(user_lower.name_abbreviation.downcase)).to be_nil
    end
  end

  describe '.default_admin' do
    let(:user) { create(:person, name_abbreviation: 'ADM') }
    let(:admins) { create_list(:admin, 2) }
    let(:admin) { create(:admin, name_abbreviation: 'ADM') }

    it 'returns the default admin - first admin' do
      user
      admins
      expect(described_class.default_admin).to eq admins.first
    end

    it 'returns the default admin - ADM' do
      admins
      admin
      expect(described_class.default_admin).to eq admin
    end

    it 'returns nil if no admin' do
      expect(described_class.default_admin).to be_nil
    end
  end

  describe '#generate_qr_code' do
    let(:user) { create(:user) }

    it 'generates an otp_secret and a QR code svg' do
      svg = nil
      expect { svg = user.generate_qr_code }.to change { user.reload.encrypted_otp_secret }.from(nil)
      expect(svg).to include('<svg')
    end

    it 're-enrolls instead of raising when the stored ciphertext can no longer be decrypted' do
      user.generate_qr_code
      previous_secret = user.reload.otp_secret
      # simulate a corrupted/undecryptable ciphertext (e.g. after an OTP_SECRET_KEY rotation)
      # while keeping the iv/salt otherwise well-formed.
      user.update_columns(encrypted_otp_secret: user.encrypted_otp_secret.reverse)
      user.instance_variable_set(:@otp_secret, nil)

      expect { user.generate_qr_code }.not_to raise_error
      expect(user.reload.otp_secret).to be_present
      expect(user.otp_secret).not_to eq(previous_secret)
    end
  end

  describe '#validate_and_consume_otp!' do
    let(:user) { create(:user) }

    before do
      user.generate_qr_code
      user.update!(otp_required_for_login: true)
    end

    def corrupt_otp_secret!(user)
      # simulate a corrupted/undecryptable ciphertext (e.g. after an OTP_SECRET_KEY rotation) -
      # this is what login, the account settings form, and the 2FA verify endpoint all hit.
      user.update_columns(encrypted_otp_secret: user.encrypted_otp_secret.reverse) # rubocop:disable Rails/SkipsModelValidations
      user.instance_variable_set(:@otp_secret, nil)
    end

    it 'returns false instead of raising when undecryptable' do
      corrupt_otp_secret!(user)

      result = nil
      expect { result = user.validate_and_consume_otp!('123456') }.not_to raise_error
      expect(result).to be false
    end

    it 'keeps the secret and 2FA, as the password has not been checked yet' do
      corrupt_otp_secret!(user)

      user.validate_and_consume_otp!('123456')

      expect(user.reload.encrypted_otp_secret).to be_present
      expect(user.otp_required_for_login).to be true
    end
  end

  describe '#discard_undecryptable_otp_secret!' do
    let(:user) { create(:user) }

    before do
      user.generate_qr_code
      user.update!(otp_required_for_login: true)
    end

    it 'discards an undecryptable secret and switches 2FA off, so the user can re-enroll' do
      user.update_columns(encrypted_otp_secret: user.encrypted_otp_secret.reverse) # rubocop:disable Rails/SkipsModelValidations
      user.instance_variable_set(:@otp_secret, nil)

      user.discard_undecryptable_otp_secret!

      expect(user.reload.encrypted_otp_secret).to be_nil
      expect(user.otp_required_for_login).to be false
    end

    it 'keeps a readable secret' do
      expect { user.discard_undecryptable_otp_secret! }.not_to(change { user.reload.encrypted_otp_secret })
      expect(user.otp_required_for_login).to be true
    end
  end

  describe 'token_version' do
    let(:person) { create(:person) }
    let(:versions) { -> { person.reload.slice(:login_token_version, :api_token_version).values } }

    it 'changes for both kinds when the password changes' do
      expect { person.update!(password: 'changed123', password_confirmation: 'changed123') }
        .to change(&versions).from([0, 0]).to([1, 1])
    end

    it 'changes for both kinds when two-factor sign in is turned on' do
      expect { person.update!(otp_secret: User.generate_otp_secret, otp_required_for_login: true) }
        .to change(&versions).to([1, 1])
    end

    it 'changes for both kinds when the account is deactivated' do
      expect { person.update!(account_active: false) }.to change(&versions).to([1, 1])
    end

    it 'changes for both kinds when the account loses its confirmation, not when it is confirmed again' do
      token = Usecases::Authentication::BuildToken.by_user(person)

      expect { person.update!(confirmed_at: nil) }.to change(&versions).to([1, 1])
      expect { person.update!(confirmed_at: Time.current) }.not_to change(&versions)
      expect(Usecases::Authentication::LoginToken.user_for(token)).to be_nil
    end

    it 'does not change when the account is locked' do
      expect { person.lock_access!(send_instructions: false) }.not_to change(&versions)
    end

    it 'changes for both kinds when the same save changes the account type' do
      person.update!(type: 'Admin', account_active: false)

      expect(User.unscoped.find(person.id).slice(:login_token_version, :api_token_version).values).to eq([1, 1])
    end

    it 'changes for both kinds when the account is soft deleted and when it is restored' do
      person.destroy
      expect(User.with_deleted.find(person.id).slice(:login_token_version, :api_token_version).values).to eq([1, 1])

      User.with_deleted.find(person.id).restore
      expect(versions.call).to eq([2, 2])
    end

    it 'does not change when a two-factor secret is set up but not turned on' do
      expect { person.update!(otp_secret: User.generate_otp_secret) }.not_to change(&versions)
    end

    it 'changes for both kinds when an unreadable two-factor secret is discarded' do
      person.update!(otp_secret: User.generate_otp_secret, otp_required_for_login: true)
      allow(person).to receive(:otp_secret).and_raise(OpenSSL::Cipher::CipherError)

      expect { person.discard_undecryptable_otp_secret! }.to change(&versions).from([1, 1]).to([2, 2])
      expect(person.reload.otp_required_for_login).to be false
    end

    it 'keeps allowing tokens while the account is locked after failed sign in attempts' do
      person.lock_access!(send_instructions: false)

      expect(person.token_access_allowed?).to be true
      expect(person.active_for_authentication?).to be false
    end

    it 'does not allow tokens while an administrator locked the account' do
      person.lock_by_admin!

      expect(person.reload.token_access_allowed?).to be false
    end

    it 'does not allow tokens for a deactivated account' do
      person.update!(account_active: false)

      expect(person.token_access_allowed?).to be false
    end

    it 'changes for both kinds on an administrator lock, which unlocking undoes only for that lock' do
      expect { person.lock_by_admin! }.to change(&versions).to([1, 1])
      expect(person.reload).to have_attributes(account_active: false, deactivated_by_lock: true, locked_by_admin: true)
      expect(person.token_access_allowed?).to be false

      person.unlock_by_admin!

      expect(person.reload).to have_attributes(account_active: true, deactivated_by_lock: false, locked_by_admin: false,
                                               locked_at: nil)
      expect(person.token_access_allowed?).to be true
    end

    it 'keeps an administrator lock in place after the unlock period and against unlock_access!' do
      person.lock_by_admin!
      person.reload.update_columns(locked_at: 1.year.ago) # rubocop:disable Rails/SkipsModelValidations

      expect(person.access_locked?).to be true
      expect(person.unlock_access!).to be false
      expect(person.reload.locked_by_admin).to be true
      expect(person.inactive_message).to eq(:locked)
    end

    it 'keeps an inactive account inactive through an administrator lock and unlock' do
      person.update!(account_active: false)

      person.lock_by_admin!
      person.unlock_by_admin!

      expect(person.reload).to have_attributes(account_active: false, deactivated_by_lock: false)
    end

    it 'forgets the administrator lock mark when the account is (de)activated otherwise' do
      person.lock_by_admin!
      person.reload.update!(account_active: true)
      person.update!(account_active: false)

      person.unlock_by_admin!

      expect(person.reload).to have_attributes(account_active: false, deactivated_by_lock: false)
    end

    it 'does not change on an unrelated update' do
      expect { person.update!(first_name: 'Other') }.not_to change(&versions)
    end

    it 'ends only the API tokens on request' do
      expect { person.invalidate_login_tokens!(:api) }.to change(&versions).to([0, 1])
      expect(person.token_version(:api)).to eq(1)
    end

    it 'counts every bump, also from a stale object' do
      stale = User.find(person.id)
      person.invalidate_login_tokens!

      stale.invalidate_login_tokens!

      expect(versions.call).to eq([2, 2])
    end
  end

  describe '#increment_counter' do
    let(:described_method) { :increment_counter }
    let(:element) { described_class::COUNTER_KEYS.sample }
    let(:some_key) { Faker::Lorem.word }
    let(:counters) { { some_key => '0' } }
    let(:user) { create(:user, counters: counters) }

    it 'increments the counter when no value is set for default elements' do
      expect { user.send(described_method, element) }.to change { user.reload.counters[element].to_i }.by(1)
    end

    it 'increments the counter for non default element when a value preset' do
      expect { user.send(described_method, some_key) }.to change { user.reload.counters[some_key].to_i }.by(1)
    end
  end
end
