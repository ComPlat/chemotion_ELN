# frozen_string_literal: true

require 'rails_helper'

RSpec.describe ChemSpectraConfig do
  let(:app_config) { instance_double(AppConfig) }

  def config_with(url)
    allow(app_config).to receive(:get_value).with('spectra.chemspectra.url').and_return(url)
    described_class.new(app_config)
  end

  describe '#enabled?' do
    it 'is false while spectra.chemspectra.url is unset' do
      expect(config_with(nil)).not_to be_enabled
    end

    it 'is false for an empty spectra.chemspectra.url' do
      expect(config_with('')).not_to be_enabled
    end

    it 'is true once spectra.chemspectra.url is set' do
      expect(config_with('http://spectra:3007')).to be_enabled
    end
  end

  describe '#url' do
    it 'is nil for an empty spectra.chemspectra.url' do
      expect(config_with('').url).to be_nil
    end

    it 'is the url as set' do
      expect(config_with('http://spectra:3007').url).to eq('http://spectra:3007')
    end
  end
end
