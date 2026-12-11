# frozen_string_literal: true

require 'rails_helper'

RSpec.describe Simulation::Nmrdb do
  subject(:nmrdb) { described_class.new(molfile: 'a molfile') }

  let(:url_1h) { 'https://nmrdb.example/1h' }

  around do |example|
    names = %w[NMRDB_URL_1H NMRDB_URL_13C]
    saved = names.index_with { |name| ENV.fetch(name, nil) }
    names.each { |name| ENV.delete(name) }
    example.run
  ensure
    saved.each { |name, value| value.nil? ? ENV.delete(name) : ENV[name] = value }
  end

  before do
    allow(Net::HTTP).to receive(:post_form)
      .and_return(instance_double(Net::HTTPOK, is_a?: true, body: '{"spinus": []}'))
  end

  # nmrdb_url_1h in config/app_config.yml; the variable keeps the name installations already set
  it 'asks the service named by NMRDB_URL_1H', :aggregate_failures do
    ENV['NMRDB_URL_1H'] = url_1h

    expect(nmrdb.fetch[:response_1h]).to eq('{"spinus": []}')
    expect(Net::HTTP).to have_received(:post_form).with(URI(url_1h), 'molfile' => 'a molfile')
  end

  it 'asks no service without a url', :aggregate_failures do
    expect(nmrdb.fetch).to eq(response_1h: nil, response_13c: nil)
    expect(Net::HTTP).not_to have_received(:post_form)
  end
end
