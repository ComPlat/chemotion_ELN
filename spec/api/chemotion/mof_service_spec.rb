# frozen_string_literal: true

require 'rails_helper'

RSpec.describe MofService do
  let(:service_url) { 'http://converter:4000/' }
  let(:cif) { "data_test\n_cell_length_a 1.0\n" }
  let(:converter_config) do
    ActiveSupport::OrderedOptions.new.tap do |config|
      config.url = service_url
      config.mof = true
      config.profile = 'eln-profile'
      config.secret_key = 'converter-secret'
    end
  end

  # The converter returns every value as a string under a "mofid." namespace.
  let(:converter_response) do
    {
      'mofid.mofid' => '[Cu][O].[O-]C(=O)c1cc(C(=O)[O-])cc(C(=O)[O-])c1 MOFid-v1.tbo.cat0',
      'mofid.mofkey' => 'Cu.VWYSYJQFPPLOBQ.MOFkey-v1.tbo',
      'mofid.smiles' => '[Cu][O].[O-]C(=O)c1cc(C(=O)[O-])cc(C(=O)[O-])c1',
      'mofid.smiles_nodes' => '[Cu][O]',
      'mofid.smiles_linkers' => '[O-]C(=O)c1cc(C(=O)[O-])cc(C(=O)[O-])c1',
      'mofid.topology' => 'tbo',
      'mofid.cat' => '0',
      'mofid.ccdc_number' => '',
      'mofid.node_ratios' => '3',
      'mofid.linker_ratios' => '4',
    }
  end

  around do |example|
    previous_config = Rails.configuration.try(:converter)
    Rails.configuration.converter = converter_config
    example.run
  ensure
    Rails.configuration.converter = previous_config
  end

  describe '.enabled?' do
    it 'disables MOF without making a request when the flag is absent and the converter URL is present' do
      converter_config.delete(:mof)
      allow(HTTParty).to receive(:post).and_call_original

      expect(described_class).not_to be_enabled
      expect(described_class.new(cif).analyze).to be_nil
      expect(HTTParty).not_to have_received(:post)
    end

    it 'is true when MOF is explicitly enabled with a valid converter URL' do
      expect(described_class).to be_enabled
      expect(described_class).not_to be_disabled
    end

    it 'disables MOF without making a request when the flag is false and the converter URL is present' do
      converter_config.mof = false
      allow(HTTParty).to receive(:post).and_call_original

      expect(described_class).not_to be_enabled
      expect(described_class.new(cif).analyze).to be_nil
      expect(HTTParty).not_to have_received(:post)
    end

    it 'is false when the converter configuration is absent' do
      allow(Rails.configuration).to receive(:converter).and_return(nil)
      expect(described_class).not_to be_enabled
      expect(described_class).to be_disabled
      expect(described_class.new(cif).analyze).to be_nil
    end

    [nil, '', 'not a URL', 'ftp://converter:4000/', 'http:///mofid'].each do |url|
      context "with an invalid converter URL #{url.inspect}" do
        let(:service_url) { url }

        it 'disables MOF without making a request' do
          expect(described_class).not_to be_enabled
          expect(described_class).to be_disabled
          expect(described_class.new(cif).analyze).to be_nil
        end
      end
    end
  end

  describe '#analyze' do
    [
      'http://converter:4000',
      'http://converter:4000/api/v1',
      'http://converter:4000/api/v1/',
      'https://converter.example.test/api/v1/',
    ].each do |base_url|
      context "with base URL #{base_url}" do
        let(:service_url) { base_url }

        it 'preserves the API prefix and appends mofid exactly once' do
          stub = stub_request(:post, "#{base_url.chomp('/')}/mofid")
                 .to_return(status: 200, body: converter_response.to_json)

          expect(described_class.new(cif).analyze['mofid']).to eq(converter_response['mofid.mofid'])
          expect(stub).to have_been_requested.once
        end
      end
    end

    it 'strips the "mofid." prefix and returns the bare MOFid fields' do
      stub_request(:post, "#{service_url}mofid")
        .to_return(status: 200, body: converter_response.to_json, headers: { 'Content-Type' => 'application/json' })

      result = described_class.new(cif).analyze

      expect(result).to include(
        'mofid' => converter_response['mofid.mofid'],
        'mofkey' => converter_response['mofid.mofkey'],
        'topology' => 'tbo',
      )
    end

    it 'parses the comma-separated ratio strings into integer arrays' do
      stub_request(:post, "#{service_url}mofid")
        .to_return(status: 200, body: converter_response.merge('mofid.node_ratios' => '3,1').to_json)

      result = described_class.new(cif).analyze

      expect(result['node_ratios']).to eq([3, 1])
      expect(result['linker_ratios']).to eq([4])
    end

    ratio_cases = {
      '1.5,2' => [nil, 2],
      'bad,2' => [nil, 2],
      '1,,3' => [1, nil, 3],
      ',2' => [nil, 2],
      '1,' => [1, nil],
      'bad' => [nil],
      ' 3 , 2 ' => [3, 2],
      '0,2' => [0, 2],
    }
    %w[node_ratios linker_ratios].each do |ratio_key|
      ratio_cases.each do |input, expected|
        it "preserves positions in #{ratio_key} for #{input.inspect}" do
          stub_request(:post, "#{service_url}mofid")
            .to_return(status: 200, body: converter_response.merge("mofid.#{ratio_key}" => input).to_json)

          result = described_class.new(cif).analyze

          expect(result[ratio_key]).to eq(expected)
        end
      end
    end

    context 'when the converter tags the identifiers with its build and temp filename' do
      let(:tagged_response) do
        converter_response.merge(
          'mofid.mofid' => "#{converter_response['mofid.mofid']}.mofidwrapper0.1.0-mofid36873683;mof2026-1-abc",
          'mofid.mofkey' => "#{converter_response['mofid.mofkey']}.mofidwrapper0.1.0-mofid36873683",
        )
      end

      before do
        stub_request(:post, "#{service_url}mofid").to_return(status: 200, body: tagged_response.to_json)
      end

      it 'drops the build tag and names the MOFid after the original file' do
        result = described_class.new(cif, filename: '755080 (1).cif').analyze

        expect(result['mofid']).to eq("#{converter_response['mofid.mofid']};755080_(1)")
        expect(result['mofkey']).to eq(converter_response['mofid.mofkey'])
      end

      {
        'framework A;part.cif' => 'framework_A_part',
        "framework\tA\r\nB.cif" => 'framework_A__B',
        "framework\vA\fB.cif" => 'framework_A_B',
        "framework\u00A0A.cif" => 'framework_A',
        'framework;part;B.cif' => 'framework_part_B',
        '/tmp/HKUST-1_α.cif' => 'HKUST-1_α',
      }.each do |filename, name|
        it "uses a delimiter-safe filename stem for #{filename.inspect}" do
          result = described_class.new(cif, filename: filename).analyze

          expect(result['mofid']).to eq("#{converter_response['mofid.mofid']};#{name}")
          expect(result['mofkey']).to eq(converter_response['mofid.mofkey'])
        end
      end

      it 'leaves the name off when the original filename is unknown' do
        expect(described_class.new(cif).analyze['mofid']).to eq(converter_response['mofid.mofid'])
      end

      it 'leaves the name off when the original filename is empty' do
        expect(described_class.new(cif, filename: '').analyze['mofid']).to eq(converter_response['mofid.mofid'])
      end
    end

    it 'posts the CIF as a multipart file field' do
      stub = stub_request(:post, "#{service_url}mofid")
             .with(basic_auth: %w[eln-profile converter-secret],
                   headers: { 'Content-Type' => %r{\Amultipart/form-data} })
             .to_return(status: 200, body: converter_response.to_json)

      described_class.new(cif).analyze

      expect(stub).to have_been_requested
    end

    it 'keeps the MOF timeout below the browser timeout' do
      stub_request(:post, "#{service_url}mofid").to_return(status: 200, body: converter_response.to_json)
      allow(HTTParty).to receive(:post).and_call_original

      described_class.new(cif).analyze

      expect(HTTParty).to have_received(:post).with("#{service_url}mofid", hash_including(timeout: 180))
    end

    it 'returns nil when the converter returns an empty object (runtime missing)' do
      stub_request(:post, "#{service_url}mofid").to_return(status: 200, body: '{}')

      expect(described_class.new(cif).analyze).to be_nil
    end

    [[], [{}], '', 'unexpected text', 42, true, false, nil].each do |body|
      it "returns nil for a non-object converter body: #{body.inspect}" do
        stub_request(:post, "#{service_url}mofid").to_return(status: 200, body: body.to_json)

        expect(described_class.new(cif).analyze).to be_nil
      end
    end

    it 'returns nil when the converter errors' do
      stub_request(:post, "#{service_url}mofid")
        .to_return(status: 400, body: '{"error":"File could not be used to generate MOFid"}')

      expect(described_class.new(cif).analyze).to be_nil
    end

    it 'returns nil when CIF is blank' do
      expect(described_class.new('').analyze).to be_nil
    end
  end
end
