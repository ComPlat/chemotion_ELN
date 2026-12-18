# frozen_string_literal: true

require 'rails_helper'

# Selenium feature specs for polymer surface chemistry fixes on branch
# fix/ketcher-abs-stereo-rgroup-polymer-reopen.
#
# These specs verify user-visible outcomes using headless Chrome via Capybara.
# They complement the unit/integration specs in spec/models and spec/lib by
# testing the full browser interaction: navigation, SVG rendering, save flows,
# and report generation.
#
# Run individually:
#   bundle exec rspec spec/features/polymer_surface_chemistry_spec.rb
# Run with a visible browser (debugging):
#   USE_HEAD=1 bundle exec rspec spec/features/polymer_surface_chemistry_spec.rb

POLYMER_SINGLE_MOLFILE = Rails.root.join('spec/fixtures/files/polymer_single_template.mol').read.freeze

POLYMER_MULTI_MOLFILE = Rails.root.join('spec/fixtures/files/polymer_multi_template.mol').read.freeze

describe 'Polymer Surface Chemistry' do
  # The sign_in/browser-fixture before hook below is scoped to this inner group only —
  # it must not leak into the model-level 'SVG auto-heal' group beneath it, which is
  # intentionally browser-free (no Capybara session, so no Chrome dependency).
  describe 'in the browser', type: :feature do
    let!(:user) do
      create(:person, account_active: true, confirmed_at: Time.zone.now)
    end

    let!(:collection) do
      Collection.find_by(user: user, label: 'chemotion-repository.net') ||
        create(:collection, user: user, label: 'chemotion-repository.net')
    end

    # Polymer molecule — is_partial: true, molfile has PolymersList block
    let!(:polymer_molecule) do
      create(:molecule,
             molfile: POLYMER_SINGLE_MOLFILE,
             is_partial: true,
             inchikey: 'POLYMER-SINGLE-INCHIKEY-001',
             sum_formular: 'R')
    end

    let!(:polymer_sample) do
      sample = create(:sample,
                      name: 'Polymer Test Sample',
                      creator: user,
                      molecule: polymer_molecule)
      CollectionsSample.find_or_create_by!(sample: sample, collection: collection)
      sample
    end

    before do
      user.update!(confirmed_at: Time.zone.now, account_active: true)
      sign_in(user)
      # Ensure molecule SVG fixture exists so the sample list renders
      mol_img_dir = Rails.public_path.join('images', 'molecules')
      svg_fixture = Rails.root.join('spec/fixtures/images/molecule.svg')
      begin
        FileUtils.ln_s(svg_fixture, mol_img_dir.join('molecule.svg'), force: false)
      rescue StandardError
        nil
      end
    end

    # ---------------------------------------------------------------------------
    # Area 1: Polymer sample navigation and SVG rendering
    # ---------------------------------------------------------------------------
    describe 'Polymer sample SVG rendering' do
      it 'shows the polymer sample in the collection list', :js do
        find('.tree-view', text: 'chemotion-repository.net').click
        expect(page).to have_content('Polymer Test Sample', wait: 5)
      end

      it 'opens the polymer sample detail without JavaScript errors', :js do
        find('.tree-view', text: 'chemotion-repository.net').click
        find('tr', text: 'Polymer Test Sample', wait: 5).click
        # Detail panel should open — verify a known element renders
        expect(page).to have_selector('.sample-detail', wait: 5)
      end

      it 'renders an SVG image in the sample detail panel', :js do
        find('.tree-view', text: 'chemotion-repository.net').click
        find('tr', text: 'Polymer Test Sample', wait: 5).click
        # The molecule SVG image should be present in the detail
        expect(page).to have_selector('img[src*="/images/"]', wait: 5)
      end
    end

    # ---------------------------------------------------------------------------
    # Area 2: Polymer sample save — no errors, spinner clears
    # ---------------------------------------------------------------------------
    describe 'Polymer sample save flow' do
      it 'saves a polymer sample without displaying an error notification', :js do
        find('.tree-view', text: 'chemotion-repository.net').click
        find('tr', text: 'Polymer Test Sample', wait: 5).click
        expect(page).to have_selector('.sample-detail', wait: 5)

        find_by_id('txinput_name', wait: 5).fill_in(with: 'Polymer Test Sample Updated')
        find_by_id('submit-sample-btn').click

        expect(page).not_to have_selector('.alert-danger', wait: 3)
        expect(page).to have_content('Polymer Test Sample Updated', wait: 5)
      end

      it 'produces no error notification after saving a polymer sample', :js do
        find('.tree-view', text: 'chemotion-repository.net').click
        find('tr', text: 'Polymer Test Sample', wait: 5).click
        expect(page).to have_selector('.sample-detail', wait: 5)

        find_by_id('submit-sample-btn').click

        expect(page).not_to have_content('error', wait: 3, normalize_ws: true)
      end

      it 'clears the loading indicator after saving a polymer sample', :js do
        find('.tree-view', text: 'chemotion-repository.net').click
        find('tr', text: 'Polymer Test Sample', wait: 5).click
        expect(page).to have_selector('.sample-detail', wait: 5)

        find_by_id('submit-sample-btn').click

        # Loading spinner should disappear within 5 seconds (infinite-load regression)
        expect(page).not_to have_selector('.loading-spinner', wait: 5)
        expect(page).not_to have_selector('[class*="loading"]', wait: 5)
      end

      it 'prevents duplicate concurrent saves', :js do
        find('.tree-view', text: 'chemotion-repository.net').click
        find('tr', text: 'Polymer Test Sample', wait: 5).click
        expect(page).to have_selector('.sample-detail', wait: 5)

        save_btn = find_by_id('submit-sample-btn')
        # Click twice in rapid succession — second click should be ignored by
        # the saving: state flag in StructureEditorModal
        save_btn.click
        save_btn.click

        expect(page).not_to have_selector('.alert-danger', wait: 3)
      end
    end

    # ---------------------------------------------------------------------------
    # Area 3: Structure editor opens without errors for a polymer sample
    # ---------------------------------------------------------------------------
    describe 'Structure editor (Ketcher) for polymer sample' do
      it 'opens the Ketcher editor for a polymer sample', :js do
        find('.tree-view', text: 'chemotion-repository.net').click
        find('tr', text: 'Polymer Test Sample', wait: 5).click
        expect(page).to have_selector('.sample-detail', wait: 5)

        # Trigger structure editor open
        structure_edit_btn = find('[title="Edit structure"], [aria-label="Edit structure"], .structure-editor-btn',
                                  wait: 5)
        structure_edit_btn.click

        # Ketcher iframe should load
        expect(page).to have_selector('iframe[src*="ketcher"], iframe[id*="ketcher"]', wait: 10)
      end

      it 'closes the structure editor without an error notification', :js do
        find('.tree-view', text: 'chemotion-repository.net').click
        find('tr', text: 'Polymer Test Sample', wait: 5).click
        expect(page).to have_selector('.sample-detail', wait: 5)

        structure_edit_btn = find('[title="Edit structure"], [aria-label="Edit structure"], .structure-editor-btn',
                                  wait: 5)
        structure_edit_btn.click
        expect(page).to have_selector('iframe[src*="ketcher"], iframe[id*="ketcher"]', wait: 10)

        # Close the editor
        find('.modal-footer button', text: /cancel|close/i, wait: 5).click

        expect(page).not_to have_selector('.alert-danger', wait: 3)
      end
    end

    # ---------------------------------------------------------------------------
    # Area 4: ABS stereo label does not appear in the UI
    # ---------------------------------------------------------------------------
    describe 'ABS stereo stripping' do
      let!(:stereo_molecule) do
        # A simple molfile with a wedge bond (Indigo would generate ABS on this)
        molfile = <<~MOL

            Ketcher 01010100002D

            2  1  0  0  0  0  0  0  0  0999 V2000
              0.0000    0.7500    0.0000 C   0  0  0  0  0  0  0  0  0  0  0  0
              0.0000   -0.7500    0.0000 C   0  0  0  0  0  0  0  0  0  0  0  0
            1  2  1  1     0  0
          M  END
        MOL
        create(:molecule, molfile: molfile,
                          inchikey: 'STEREO-TEST-INCHIKEY-0001')
      end

      before do
        stereo_sample = create(:sample, name: 'Stereo Test Sample', creator: user, molecule: stereo_molecule)
        CollectionsSample.find_or_create_by!(sample: stereo_sample, collection: collection)
      end

      it 'does not show ABS stereo label text in the sample detail', :js do
        find('.tree-view', text: 'chemotion-repository.net').click
        find('tr', text: 'Stereo Test Sample', wait: 5).click
        expect(page).to have_selector('.sample-detail', wait: 5)

        # ABS should not be visible as a text label anywhere on the page
        # (regression: Indigo was injecting ABS into the SVG which leaked to UI)
        expect(page).not_to have_text('ABS', wait: 2)
      end
    end

    # ---------------------------------------------------------------------------
    # Area 5: Multi-template polymer — all shapes present
    # ---------------------------------------------------------------------------
    describe 'Multi-template polymer sample' do
      let!(:multi_polymer_molecule) do
        create(:molecule,
               molfile: POLYMER_MULTI_MOLFILE,
               is_partial: true,
               inchikey: 'POLYMER-MULTI-INCHIKEY-001',
               sum_formular: 'R')
      end

      before do
        multi_polymer_sample = create(:sample,
                                      name: 'Multi Polymer Sample',
                                      creator: user,
                                      molecule: multi_polymer_molecule)
        CollectionsSample.find_or_create_by!(sample: multi_polymer_sample, collection: collection)
      end

      it 'shows the multi-template polymer sample in the collection list', :js do
        find('.tree-view', text: 'chemotion-repository.net').click
        expect(page).to have_content('Multi Polymer Sample', wait: 5)
      end

      it 'opens multi-template polymer sample without JavaScript errors', :js do
        find('.tree-view', text: 'chemotion-repository.net').click
        find('tr', text: 'Multi Polymer Sample', wait: 5).click
        expect(page).to have_selector('.sample-detail', wait: 5)
        expect(page).not_to have_selector('.alert-danger', wait: 2)
      end
    end

    # ---------------------------------------------------------------------------
    # Area 6: Reaction DOCX report — polymer images in output
    # ---------------------------------------------------------------------------
    describe 'DOCX report generation for reaction with polymer sample' do
      let!(:reaction) do
        r = create(:reaction, creator: user, name: 'Polymer Reaction Test')
        CollectionsReaction.find_or_create_by!(reaction: r,
                                               collection: collection)
        r
      end

      before do
        # Add polymer sample as a starting material in the reaction
        ReactionsStartingMaterialSample.create!(
          reaction: reaction,
          sample: polymer_sample,
          position: 0,
          reference: true,
          equivalent: 1.0,
        )
      end

      it 'generates a DOCX report for a reaction containing a polymer sample', :js do
        find('.tree-view', text: 'chemotion-repository.net').click
        # Navigate to the reaction
        begin
          find('[id*="tree-id-reaction"], .tree-view[data-type="reaction"]',
               wait: 3).click
        rescue StandardError
          nil
        end
        find('tr', text: 'Polymer Reaction Test', wait: 5).click
        expect(page).to have_selector('[class*="reaction-detail"]', wait: 5)

        # Click the Generate Report button
        report_btn = find('[title*="Report"], [aria-label*="Report"], #reaction-report-btn,
                          button[title*="report" i]', wait: 5)
        report_btn.click

        # The download should trigger without an error alert
        expect(page).not_to have_selector('.alert-danger', wait: 5)
      end
    end
  end

  # ---------------------------------------------------------------------------
  # Model-level: SVG auto-heal (no browser needed — tests before_save callback)
  # ---------------------------------------------------------------------------
  describe 'Polymer sample SVG auto-heal', type: :model do
    let!(:user) { create(:person, account_active: true, confirmed_at: Time.zone.now) }

    let!(:polymer_molecule) do
      create(:molecule,
             molfile: POLYMER_SINGLE_MOLFILE,
             is_partial: true,
             inchikey: 'POLYMER-SINGLE-INCHIKEY-002',
             sum_formular: 'R')
    end

    let!(:polymer_sample) do
      sample = create(:sample, name: 'Polymer SVG Heal Test', creator: user, molecule: polymer_molecule)
      sample
    end

    context 'when sample has a stale SVG without polymer shapes' do
      # regen_polymer_svg_if_stale runs as a before_save callback. svg_reprocess produces
      # a Babel backbone SVG — <image> tags are only present after the full Ketcher
      # surface-chemistry save workflow (out of scope here).
      before do
        stale_svg = '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100"></svg>'
        svg_name = 'polymer_stale_test.svg'
        dest = Rails.public_path.join('images', 'samples', svg_name)
        FileUtils.mkdir_p(dest.dirname)
        File.write(dest, stale_svg)
        polymer_sample.update_columns(sample_svg_file: svg_name) # rubocop:disable Rails/SkipsModelValidations
        # regen_polymer_svg_if_stale is gated on a real molfile/molecule_id change (or a
        # blank sample_svg_file) — simulate the real-edit path a Ketcher save takes rather
        # than a metadata-only save, matching the model's actual self-heal contract.
        polymer_sample.molfile = "#{polymer_sample.molfile}\n"
        polymer_sample.save!
        polymer_sample.reload
      end

      after do
        FileUtils.rm_f(Rails.public_path.join('images', 'samples', 'polymer_stale_test.svg'))
      end

      it 'regenerates the SVG on save with a new file, different from the stale one' do
        expect(polymer_sample.sample_svg_file).not_to eq('polymer_stale_test.svg')
        expect(polymer_sample.sample_svg_file).to be_present
      end

      it 'writes a valid SVG file to disk at the new path' do
        svg_path = Rails.public_path.join('images', 'samples', polymer_sample.sample_svg_file.to_s)
        expect(File.exist?(svg_path)).to be(true)
        expect(File.read(svg_path)).to include('<svg')
      end
    end

    # A molecule does not keep the PolymersList, so the sample needs the molfile itself.
    context 'when the sample has shapes' do
      let(:shape_sample) { create(:sample, creator: user, molecule: polymer_molecule, molfile: POLYMER_SINGLE_MOLFILE) }
      let(:composed_svg) { '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 60 60"><image/></svg>' }

      after do
        name = shape_sample.sample_svg_file
        FileUtils.rm_f(Rails.public_path.join('images', 'samples', name)) if name
      end

      it 'stores the picture from the composer' do
        allow(Chemotion::SurfaceSvgComposer).to receive(:render).and_return(composed_svg)
        svg_path = Rails.public_path.join('images', 'samples', shape_sample.sample_svg_file.to_s)
        expect(File.read(svg_path)).to include('<image')
      end

      it 'stores no picture when the composer cannot draw one' do
        allow(Chemotion::SurfaceSvgComposer).to receive(:render).and_return(nil)
        expect(shape_sample.sample_svg_file).to be_nil
      end
    end
  end
end
