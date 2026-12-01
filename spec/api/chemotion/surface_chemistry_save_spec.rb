# frozen_string_literal: true

require 'rails_helper'

# From the structure editor to the stored picture. Indigo's answers are recorded (spec/fixtures/surface_chemistry).
RSpec.describe 'Saving a drawing with shapes', type: :request do
  include_context 'api request authorization context'

  let(:indigo_url) { 'http://indigo.test/' }
  let(:pictures) { Rails.public_path.join('images', 'samples') }
  let(:sample) { create(:sample, creator: user, collections: [create(:collection, user: user)]) }
  let(:editor_svg) { '<svg xmlns="http://www.w3.org/2000/svg"><title>epam-ketcher-ssc</title><image/></svg>' }
  let!(:files_before) { Dir.children(pictures) }

  def fixture(name)
    Rails.root.join('spec/fixtures/surface_chemistry', name).read
  end

  def edit(name)
    post '/api/v1/molecules', params: { molfile: fixture("#{name}.mol"), svg_file: editor_svg }, as: :json
    JSON.parse(response.body)
  end

  def save(attributes)
    put "/api/v1/samples/#{sample.id}", params: { container: { attachments: [], children: [] } }.merge(attributes),
                                        as: :json
    sample.reload
  end

  def edit_and_save(name)
    molecule = edit(name)
    save(molfile: fixture("#{name}.mol"), molecule_id: molecule['id'],
         sample_svg_file: molecule['temp_svg'].presence)
  end

  def picture_of?(name)
    Chemotion::SurfaceSvgComposer.current?(pictures.join(sample.sample_svg_file).read, fixture("#{name}.mol"))
  end

  before do
    allow(PubChem).to receive_messages(fetch_record_from_inchikey: [nil, :not_found], get_molfile_by_smiles: nil)
    allow(Rails.configuration.indigo_service).to receive_messages(indigo_service_url: indigo_url, disabled?: false)
    stub_request(:post, "#{indigo_url}v2/indigo/render").to_return do |request|
      name = %w[mixed pure dative].find { |n| fixture("#{n}.ctab") == JSON.parse(request.body)['struct'] }
      name ? { body: fixture("#{name}.indigo.svg") } : { status: 400 }
    end
  end

  after { (Dir.children(pictures) - files_before).each { |name| FileUtils.rm_f(pictures.join(name)) } }

  %w[mixed pure dative].each do |name|
    it "stores the picture that the dialog showed (#{name})", :aggregate_failures do
      edit_and_save(name)
      expect(picture_of?(name)).to be(true)
      expect(sample.sample_svg_file).to match(/\A\h{128}\.svg\z/)
      expect(Dir.children(pictures).grep(/TMPFILE/) - files_before).to be_empty
    end
  end

  it 'replaces the picture when the drawing changes' do
    edit_and_save('mixed')
    edit_and_save('pure')
    expect(picture_of?('pure')).to be(true)
  end

  it 'saves the drawing without a picture when Indigo does not answer, and draws it on a later save',
     :aggregate_failures do
    edit_and_save('mixed')
    indigo = stub_request(:post, "#{indigo_url}v2/indigo/render").to_timeout
    edit_and_save('pure')
    expect([sample.molfile, sample.sample_svg_file]).to eq([fixture('pure.mol'), nil])
    remove_request_stub(indigo)
    save(name: 'renamed')
    expect(picture_of?('pure')).to be(true)
  end
end
