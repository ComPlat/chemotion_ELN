# frozen_string_literal: true

FactoryBot.define do
  factory :user_llm_setting do
    association :user

    provider_type { 'custom' }

    trait :global do
      provider_type { 'global' }
    end
  end

  factory :user_task_model_mapping do
    association :user

    task_name { 'sds_extraction' }
    model     { 'kit.qwen3.5-397b-A17b' }
  end
end
