# frozen_string_literal: true

require 'rails_helper'

load 'db/migrate/20261120100000_matrice_surface_chemistry_editor.rb'

# rubocop:disable RSpec/DescribeClass
RSpec.describe 'migration 20261120100000: matrice surfaceChemistryEditor' do
  let(:migration) { MatriceSurfaceChemistryEditor.new }
  let(:name) { MatriceSurfaceChemistryEditor::MATRICE_NAME }
  let(:row) { -> { Matrice.with_deleted.find_by(name: name) } }

  before { Matrice.with_deleted.where(name: name).find_each(&:really_destroy!) }

  it 'enables the editor for every user' do
    migration.up

    expect(row.call).to have_attributes(enabled: true, deleted_at: nil, configs: { 'editor' => 'surfaceChemistry' })
  end

  it 'removes the row for good on down' do
    migration.up
    migration.down

    expect(row.call).to be_nil
  end

  it 'runs up again after down' do
    migration.up
    migration.down

    expect { migration.up }.not_to raise_error
    expect(row.call).to have_attributes(enabled: true, deleted_at: nil)
  end

  it 'brings back a soft-deleted row' do
    Matrice.create!(name: name, label: name, enabled: false).destroy

    expect { migration.up }.not_to raise_error
    expect(Matrice.with_deleted.where(name: name).count).to eq 1
    expect(row.call).to have_attributes(enabled: true, deleted_at: nil)
  end
end
# rubocop:enable RSpec/DescribeClass
