# frozen_string_literal: true

require 'rails_helper'

RSpec.describe ConverterConfig do
  let(:app_config) { instance_double(AppConfig) }

  def config_with(values)
    allow(app_config).to receive(:get_value) { |key| values[key] }
    described_class.new(app_config)
  end

  describe '#enabled?' do
    it 'is false while converter.url is unset' do
      expect(config_with('converter.url' => nil)).not_to be_enabled
    end

    it 'is false for an empty converter.url' do
      expect(config_with('converter.url' => '')).not_to be_enabled
    end

    it 'is true once converter.url is set' do
      expect(config_with('converter.url' => 'http://converter:4000/')).to be_enabled
    end
  end

  describe '#url' do
    # labimotion only asks whether url is truthy before it sends an upload to the converter
    it 'is nil for an empty converter.url' do
      expect(config_with('converter.url' => '').url).to be_nil
    end
  end

  it 'answers the other reads of the labimotion gem from converter.*', :aggregate_failures do
    config = config_with('converter.profile' => 'client', 'converter.secret_key' => 'key',
                         'converter.timeout' => 30, 'converter.ext' => %w[.csv])

    expect(config.profile).to eq('client')
    expect(config.secret_key).to eq('key')
    expect(config.timeout).to eq(30)
    expect(config.ext).to eq(%w[.csv])
  end

  it 'is what the labimotion gem reads as Rails.configuration.converter' do
    expect(Rails.configuration.converter).to be_a(described_class)
  end
end
