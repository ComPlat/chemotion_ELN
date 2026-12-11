# frozen_string_literal: true

require 'rails_helper'

# Boot-time configuration: each example re-`load`s the initializer and reads the effective Devise.*
# values, then restores ENV and re-loads it.
RSpec.describe 'config/initializers/devise.rb security baseline' do # rubocop:disable RSpec/DescribeClass
  env_keys = %w[
    DEVISE__BCRYPT_COST
    DEVISE__PASSWORD_MIN_LENGTH
    DEVISE__PASSWORD_MAX_LENGTH
    DEVISE__MAXIMUM_ATTEMPTS
  ].freeze

  def load_devise_initializer
    load Rails.root.join('config/initializers/devise.rb')
  end

  around do |example|
    example.run
  ensure
    env_keys.each { |key| ENV.delete(key) }
    load_devise_initializer
  end

  context 'without DEVISE_* environment variables (single-tenant default)' do
    before { load_devise_initializer }

    it 'keeps the bcrypt fast path in test' do
      expect(Devise.stretches).to eq(1)
    end

    it 'keeps the shipped password length 8..72' do
      expect(Devise.password_length).to eq(8..72)
    end

    it 'keeps the shipped lockout threshold of 5 attempts' do
      expect(Devise.maximum_attempts).to eq(5)
    end
  end

  context 'with DEVISE_* environment variables (operator baseline)' do
    before do
      ENV['DEVISE__BCRYPT_COST'] = '12'
      ENV['DEVISE__PASSWORD_MIN_LENGTH'] = '12'
      ENV['DEVISE__PASSWORD_MAX_LENGTH'] = '64'
      ENV['DEVISE__MAXIMUM_ATTEMPTS'] = '3'
      load_devise_initializer
    end

    it 'applies the configured bcrypt cost' do
      expect(Devise.stretches).to eq(12)
    end

    it 'applies the configured password length range' do
      expect(Devise.password_length).to eq(12..64)
    end

    it 'applies the configured lockout threshold' do
      expect(Devise.maximum_attempts).to eq(3)
    end

    it 'exposes the effective minimum password length through the User model' do
      expect(User.password_length.min).to eq(12)
    end
  end

  describe 'OmniAuth registration' do
    before { load_devise_initializer }

    it 'registers every known provider with a setup phase and no credentials' do
      expect(Devise.omniauth_configs.keys).to match_array(Chemotion::OmniauthProviders::PROVIDERS)
      expect(Devise.omniauth_configs.values.map { |config| config.options[:setup] }).to all(respond_to(:call))
      expect(Devise.omniauth_configs[:github].args.grep(String)).to be_empty
    end
  end
end
