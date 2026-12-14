# frozen_string_literal: true

require 'rails_helper'

describe Chemotion::UiAPI do
  let(:user) { create(:user) }

  before do
    allow_any_instance_of(WardenAuthentication).to(
      receive(:current_user).and_return(user),
    )
  end

  context 'GET /api/v1/ui/initialize' do
    def stub_config_keys(hash)
      app_config = AppConfig.new
      allow(AppConfig).to receive(:new).and_return(app_config)
      allow(app_config).to receive(:get_value).and_call_original
      hash.each do |key, value|
        allow(app_config).to receive(:get_value).with(key).and_return(value)
      end
    end

    describe 'without spectra config' do
      before do
        stub_config_keys('spectra.chemspectra.url' => nil)

        get '/api/v1/ui/initialize'
      end

      it 'return ChemSpectra config' do
        rsp = JSON.parse(response.body)
        expect(rsp['has_chem_spectra']).to be(false)
      end
    end

    describe 'with spectra config' do
      before do
        stub_config_keys('spectra.chemspectra.url' => 'http://chemspectra')

        get '/api/v1/ui/initialize'
      end

      it 'return ChemSpectra config' do
        rsp = JSON.parse(response.body)
        expect(rsp['has_chem_spectra']).to be(true)
      end
    end

    describe 'with empty service urls' do
      before do
        stub_config_keys('spectra.chemspectra.url' => '', 'converter.url' => '')

        get '/api/v1/ui/initialize'
      end

      it 'reports both services as off', :aggregate_failures do
        rsp = JSON.parse(response.body)
        expect(rsp['has_chem_spectra']).to be(false)
        expect(rsp['has_converter']).to be(false)
      end
    end

    describe 'ui_components config' do
      before do
        stub_config_keys(
          'ui_components.weighing_tasks' => true,
          'ui_components.sample_explorer' => nil,
        )

        get '/api/v1/ui/initialize'
      end

      it 'returns the ui_components map' do
        rsp = JSON.parse(response.body)
        expect(rsp['ui_components']).to eq('weighing_tasks' => true, 'sample_explorer' => nil)
      end
    end
  end
end
