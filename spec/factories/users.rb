# frozen_string_literal: true

FactoryBot.define do
  factory :user do
    initialize_with { type.present? ? type.constantize.new : User.new }

    type { nil }
    sequence(:email) { |n| "foobar#{n}@bar.de" }
    first_name { 'first_name' }
    last_name { 'last_name' }
    sequence(:name_abbreviation) do |n|
      ltrs = [*'a'..'z', *'A'..'Z'] # 52 alphabetic characters
      chrs = [*0..9] + ltrs         # 62 alphanumeric characters
      "#{ltrs[n / 52 / 62 % 62]}#{chrs[n / 62 % 62]}#{chrs[n % 62]}"
    end
    password { 'testtest' }
    password_confirmation { 'testtest' }
    # active, as the accounts that sign in are; login tokens and sessions require it
    account_active { true }

    callback(:after_create) do |user|
      profile = user.profile
      data = profile&.data
      unless data.nil?
        # the configured default (profile_default.layout), for every user type — Profile only
        # seeds it for a Person
        data[:layout] = Profile.default_layouts['layout']
        profile.update_columns(data: data) # rubocop:disable Rails/SkipsModelValidations
      end
    end

    factory :generic_user do
      callback(:after_create) do |user|
        UserRole::GENERIC_ADMIN_SCOPES.each do |scope|
          user.grant_role!(UserRole::GENERIC_ADMIN, scope_type: scope)
        end
      end
    end
  end
end
