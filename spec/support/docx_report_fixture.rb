# frozen_string_literal: true

RSpec.shared_context 'DOCX report fixture' do
  def report_fixture(count)
    user = create(:user)
    collection = create(:collection, user: user)
    text = { 'ops' => [{ 'insert' => 'Recorded observation: ', 'attributes' => { 'bold' => true } },
                       { 'insert' => "Clear solution at room temperature.\n" }] }
    Tempfile.create(['docx-fixture', '.svg'], Rails.public_path.join('images/molecules')) do |svg|
      FileUtils.cp(Rails.root.join('spec/fixtures/images/molecule.svg'), svg.path)
      molecule = create(:molecule, molecule_svg_file: File.basename(svg.path))
      tags = Array.new(count) do |index|
        reaction = create(:reaction, name: "Fixture reaction #{index + 1}", creator: user, collections: [collection],
                                     description: text, observation: text)
        add_fixture_materials(reaction, collection, molecule, text)
        { 'id' => reaction.id, 'type' => 'reaction' }
      end
      yield create(:report, user: user, objects: tags)
    end
  end

  def add_fixture_materials(reaction, collection, molecule, text)
    %i[reactions_starting_material_sample reactions_reactant_sample reactions_product_sample].each do |role|
      sample = create(:sample, molecule: molecule, creator: collection.user, collections: [collection])
      create(role, reaction: reaction, sample: sample)
      create(:analysis_container, parent: sample.container.children.first,
                                  extended_metadata: { 'report' => true, 'content' => text.to_json })
    end
  end
end
