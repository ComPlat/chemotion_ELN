# frozen_string_literal: true

require 'rails_helper'

RSpec.describe Chemotion::OlsTermsAPI do
  let(:user) { create(:admin) }
  let(:public_directory) { Dir.mktmpdir('bao-ontologies') }

  before do
    FileUtils.mkdir_p(File.join(public_directory, 'ontologies'))
    FileUtils.cp_r(Rails.public_path.join('ontologies_default'), public_directory)
    allow(Rails).to receive(:public_path).and_return(Pathname.new(public_directory))
    allow_any_instance_of(WardenAuthentication).to receive(:current_user).and_return(user) # rubocop:disable RSpec/AnyInstance
  end

  after { FileUtils.remove_entry(public_directory) }

  def response_nodes(nodes = parsed_json_response.fetch('ols_terms'))
    nodes.flat_map { |node| [node] + response_nodes(node.fetch('children', [])) }
  end

  [true, false].each do |edited|
    it "serves the bundled BAO subtree when edited is #{edited} and no instance file exists" do
      get '/api/v1/ols_terms/list', params: { name: 'bao', edited: edited }

      expect(response).to have_http_status(:ok)
      expect(response_nodes.map { |node| node['search'] }).to include('BAO:0002753 | assay method component')
      expect(response_nodes.size).to be > 1000
    end

    it "uses bundled terms when edited is #{edited} and an empty export exists before import" do
      filename = edited ? 'bao.edited.json' : 'bao.json'
      nodes = edited ? [OlsTerm::NODE_RECENTLY_SELECTED] : []
      Rails.public_path.join('ontologies', filename).write({ ols_terms: nodes }.to_json)

      get '/api/v1/ols_terms/list', params: { name: 'bao', edited: edited }

      expect(response).to have_http_status(:ok)
      expect(response_nodes.map { |node| node['search'] })
        .to include('BAO:0002317 | quantum chemistry computational method')
    end
  end

  it 'adds BAO history to the edited list' do
    term = { 'term_id' => 'BAO:0000001', 'title' => 'bioassay', 'value' => ' BAO:0000001 | bioassay' }
    user.profile.update!(data: user.profile.data.merge('bao' => [term]))

    get '/api/v1/ols_terms/list', params: { name: 'bao' }

    expect(parsed_json_response.fetch('ols_terms').first.fetch('children')).to eq([term])
  end

  context 'with recent BAO history and a populated instance tree' do
    let(:recent_term) do
      { 'term_id' => 'BAO:0000001', 'title' => 'bioassay', 'value' => ' BAO:0000001 | bioassay' }
    end
    let(:root_term) do
      {
        'term_id' => 'BAO:0002753',
        'title' => 'assay method component',
        'value' => 'BAO:0002753 | assay method component',
        'children' => [{ 'term_id' => 'BAO:0000002', 'title' => 'test assay', 'value' => 'BAO:0000002 | test assay' }],
      }
    end

    before do
      user.profile.update!(data: user.profile.data.merge('bao' => [recent_term]))
      Rails.public_path.join('ontologies/bao.edited.json').write({ ols_terms: [root_term] }.to_json)
    end

    it 'inserts a history node without replacing the first real term or its children' do
      get '/api/v1/ols_terms/list', params: { name: 'bao' }

      nodes = parsed_json_response.fetch('ols_terms')
      expect(nodes.first).to include(
        'title' => '-- Recently selected --',
        'value' => 'recently selected',
        'selectable' => false,
        'children' => [recent_term],
      )
      expect(nodes.drop(1)).to eq([root_term])
      expect(OlsTerm::NODE_RECENTLY_SELECTED[:children]).to be_empty
    end

    it 'updates an existing history node even when it is not the first node' do
      Rails.public_path.join('ontologies/bao.edited.json').write(
        { ols_terms: [root_term, OlsTerm::NODE_RECENTLY_SELECTED] }.to_json,
      )

      get '/api/v1/ols_terms/list', params: { name: 'bao' }

      nodes = parsed_json_response.fetch('ols_terms')
      expect(nodes.first).to eq(root_term)
      expect(nodes.count { |node| node['title'] == '-- Recently selected --' }).to eq(1)
      expect(nodes.last.fetch('children')).to eq([recent_term])
    end

    it 'does not insert history into the unedited admin tree' do
      Rails.public_path.join('ontologies/bao.json').write({ ols_terms: [root_term] }.to_json)

      get '/api/v1/ols_terms/list', params: { name: 'bao', edited: false }

      expect(parsed_json_response.fetch('ols_terms')).to eq([root_term])
    end
  end

  it 'honors instance files even when all terms have been disabled' do
    OlsTerm.create!(owl_name: 'bao', term_id: 'BAO:0002317', label: 'quantum chemistry', is_enabled: false)
    Rails.public_path.join('ontologies/bao.edited.json').write(
      { ols_terms: [OlsTerm::NODE_RECENTLY_SELECTED] }.to_json,
    )

    get '/api/v1/ols_terms/list', params: { name: 'bao' }

    expect(parsed_json_response.fetch('ols_terms').size).to eq(1)
    expect(parsed_json_response.fetch('ols_terms').first.fetch('children')).to be_empty
  end

  it 'honors a populated instance file even if its terms have not been imported into the database' do
    term = { title: 'instance method', value: 'BAO:0000001 | instance method' }
    Rails.public_path.join('ontologies/bao.edited.json').write({ ols_terms: [term] }.to_json)

    get '/api/v1/ols_terms/list', params: { name: 'bao' }

    expect(parsed_json_response.fetch('ols_terms')).to eq([term.stringify_keys])
  end

  other_ontologies = %w[chmo rxno]
  edit_modes = [true, false]
  %w[bao.owl bao_complete.owl bao_complete_merged.owl].each do |filename|
    # rubocop:disable RSpec/MultipleExpectations
    it "imports BAO from #{filename} under the canonical name and serves both exports" do
      OlsTerm.create!(owl_name: 'bao', term_id: 'BAO:9999997', label: 'old BAO term')
      other_term_ids = other_ontologies.map do |name|
        OlsTerm.create!(owl_name: name, term_id: 'TEST:1', label: 'other ontology').id
      end
      upload = Rack::Test::UploadedFile.new(
        Rails.root.join('spec/fixtures/ontologies/bao.owl'),
        'application/rdf+xml',
        original_filename: filename,
      )
      post '/api/v1/admin/importOlsTerms', params: { file: upload }

      branch_term_ids = %w[BAO:0002753 BAO:0000001 BAO:0000002]
      expect(response).to have_http_status(:no_content)
      expect(OlsTerm.where(owl_name: 'bao').pluck(:term_id)).to contain_exactly(*branch_term_ids, 'DOID:4')
      expect(OlsTerm.where.not(owl_name: 'bao').pluck(:id)).to match_array(other_term_ids)

      # The full export lists every term; the picker's edited export only the BAO picker branch.
      edit_modes.each do |edited|
        export_name = edited ? 'bao.edited.json' : 'bao.json'
        expect(Rails.public_path.join('ontologies', export_name)).to exist

        get '/api/v1/ols_terms/list', params: { name: 'bao', edited: edited }
        expect(response).to have_http_status(:ok)
        expected = edited ? branch_term_ids : branch_term_ids + ['DOID:4']
        expect(response_nodes.filter_map { |node| node['term_id'] }).to match_array(expected)
      end
    end
    # rubocop:enable RSpec/MultipleExpectations
  end

  %w[chmo rxno bao_complete_custom].each do |name|
    it "preserves the filename-based import name for #{name}.owl" do
      # This fixture has explicit IDs, which non-BAO imports require.
      upload = Rack::Test::UploadedFile.new(
        Rails.root.join('spec/fixtures/ontologies/rxno_equivalent_classes.owl'),
        'application/rdf+xml',
        original_filename: "#{name}.owl",
      )
      post '/api/v1/admin/importOlsTerms', params: { file: upload }

      expect(response).to have_http_status(:no_content)
      expect(OlsTerm.where(term_id: 'RXNO:0000001').pluck(:owl_name)).to eq([name])
      expect(Rails.public_path.join('ontologies', "#{name}.json")).to exist
    end
  end

  it 'curates terms only within the selected ontology' do
    bao = OlsTerm.create!(owl_name: 'bao', term_id: 'CHEBI:1', label: 'shared term')
    chmo = OlsTerm.create!(owl_name: 'chmo', term_id: 'CHEBI:1', label: 'shared term')

    post '/api/v1/admin/olsEnableDisable', params: { owl_name: 'bao', disableIds: ['CHEBI:1 | shared term'] }

    expect(response).to have_http_status(:no_content)
    expect(bao.reload.is_enabled).to be(false)
    expect(chmo.reload.is_enabled).to be(true)
  end

  it 'keeps enabled descendants visible when a BAO parent is disabled' do
    parent = OlsTerm.create!(owl_name: 'bao', term_id: 'BAO:0002753', label: 'assay method component')
    child = OlsTerm.create!(owl_name: 'bao', term_id: 'BAO:0000001', label: 'bioassay', parent: parent)

    post '/api/v1/admin/olsEnableDisable',
         params: { owl_name: 'bao', disableIds: ['BAO:0002753 | assay method component'] }
    expect(response).to have_http_status(:no_content)

    get '/api/v1/ols_terms/list', params: { name: 'bao' }
    expect(parsed_json_response.fetch('ols_terms').last.fetch('term_id')).to eq(child.term_id)
    expect(response_nodes.filter_map { |node| node['term_id'] }).not_to include(parent.term_id)
  end
end
