# frozen_string_literal: true

require 'rails_helper'

describe UiComponents do
  describe '.enabled?' do
    def stub_config(key, value)
      allow(AppConfig).to receive(:get).and_call_original
      allow(AppConfig).to receive(:get).with("ui_components.#{key}").and_return(value)
    end

    it 'is enabled when explicitly set to true' do
      stub_config(:weighing_tasks, true)
      expect(described_class.enabled?(:weighing_tasks)).to be(true)
    end

    it 'is disabled when explicitly set to false' do
      stub_config(:weighing_tasks, false)
      expect(described_class.enabled?(:weighing_tasks)).to be(false)
    end

    it 'is disabled (fail closed) when no value is configured' do
      stub_config(:weighing_tasks, nil)
      expect(described_class.enabled?(:weighing_tasks)).to be(false)
    end

    it 'is disabled (fail closed) for an unknown component' do
      expect(described_class.enabled?(:unknown_component)).to be(false)
    end

    it 'accepts a string component name' do
      stub_config(:weighing_tasks, true)
      expect(described_class.enabled?('weighing_tasks')).to be(true)
    end

    it 'reads the real AppConfig value (ENV tier)' do
      original = ENV.fetch('UI_COMPONENTS__WEIGHING_TASKS', nil)
      ENV['UI_COMPONENTS__WEIGHING_TASKS'] = 'true'
      expect(described_class.enabled?(:weighing_tasks)).to be(true)
    ensure
      ENV['UI_COMPONENTS__WEIGHING_TASKS'] = original
    end
  end
end
