# frozen_string_literal: true

require 'rails_helper'

RSpec.describe Chemotion::SurfaceSvgRefresh do
  let(:directory) { Rails.public_path.join('images', 'samples') }
  let(:shapes) { Rails.root.join('spec/fixtures/surface_chemistry/pure.mol').read }
  let(:old_svg) { '<svg xmlns="http://www.w3.org/2000/svg"><image/></svg>' }
  let(:old_name) { "#{SecureRandom.hex(64)}.svg" }
  let(:log) { Pathname(Dir.mktmpdir).join('refresh.csv') }
  let!(:sample) { sample_with(shapes) }
  let!(:files_before) { files }

  def new_svg(molfile)
    key = Chemotion::SurfaceSvgComposer.new(Chemotion::SurfaceDrawing.new(molfile)).key
    %(<svg xmlns="http://www.w3.org/2000/svg" data-surface-key="#{key}"><image/></svg>)
  end

  # Saved without a picture, so that each example decides which one the sample has.
  def sample_with(molfile, name: old_name)
    allow(Chemotion::SurfaceSvgComposer).to receive(:render).and_return(nil)
    sample = create(:sample, creator: create(:person), molecule: create(:molecule, is_partial: true), molfile: molfile)
    File.write(directory.join(old_name), old_svg)
    sample.update_columns(sample_svg_file: name, updated_at: 1.year.ago) # rubocop:disable Rails/SkipsModelValidations
    sample.reload
  end

  def files
    Dir.children(directory).sort
  end

  def refresh(apply: false, scope: Sample.where(id: sample.id))
    results = []
    described_class.new(scope, log: log).run(apply: apply) { |result| results << result }
    results.map { |result| [result.sample_id, result.status] }
  end

  before { allow(Chemotion::SurfaceSvgComposer).to receive(:render!) { |molfile| new_svg(molfile) } }

  after do
    (files - files_before).each { |name| FileUtils.rm_f(directory.join(name)) }
    FileUtils.rm_f(directory.join(old_name))
    FileUtils.remove_entry(log.dirname)
  end

  describe 'a dry run' do
    it 'says which pictures would change, and changes nothing', :aggregate_failures do
      before = sample.attributes
      expect(refresh).to eq([[sample.id, :change]])
      expect(sample.reload.attributes).to eq(before)
      expect([files, log.exist?]).to eq([files_before, false])
    end

    it 'says which pictures are already up to date' do
      File.write(directory.join(old_name), new_svg(shapes))
      expect(refresh).to eq([[sample.id, :current]])
    end

    it 'says which drawings cannot be drawn, and why', :aggregate_failures do
      allow(Chemotion::SurfaceSvgComposer).to receive(:render!).and_raise(Chemotion::SurfaceCtab::Error, 'no template')
      results = []
      described_class.new(Sample.where(id: sample.id), log: log).run { |result| results << result }
      expect(results.map(&:status)).to eq([:failed])
      expect(results.first.detail).to include('no template')
    end

    it 'leaves out samples without shapes' do
      plain = sample_with("#{build(:molfile, type: :cubane)}\n> <PolymersList>\n\n$$$$\n")
      expect(refresh(scope: Sample.where(id: [sample.id, plain.id]))).to eq([[sample.id, :change]])
    end
  end

  describe 'a real run' do
    it 'stores the new picture and keeps the old file and the date of the sample', :aggregate_failures do
      date = sample.updated_at
      expect(refresh(apply: true)).to eq([[sample.id, :change]])
      expect(File.read(directory.join(sample.reload.sample_svg_file))).to eq(new_svg(shapes))
      expect(File.read(directory.join(old_name))).to eq(old_svg)
      expect(sample.updated_at).to eq(date)
    end

    it 'writes down the old and the new file' do
      refresh(apply: true)
      expect(CSV.read(log)).to eq([%w[sample_id old_file new_file],
                                   [sample.id.to_s, old_name, sample.reload.sample_svg_file]])
    end

    it 'changes nothing on a second run' do
      refresh(apply: true)
      expect { expect(refresh(apply: true)).to eq([[sample.id, :current]]) }.not_to(change { sample.reload.attributes })
    end

    it 'leaves a sample alone when its drawing cannot be drawn', :aggregate_failures do
      before = sample.attributes
      allow(Chemotion::SurfaceSvgComposer).to receive(:render!).and_raise(Errno::ECONNREFUSED)
      expect(refresh(apply: true)).to eq([[sample.id, :failed]])
      expect([sample.reload.attributes, files]).to eq([before, files_before])
    end

    it 'leaves a sample alone that is saved while its picture is drawn', :aggregate_failures do
      allow(Chemotion::SurfaceSvgComposer).to receive(:render!) do |molfile|
        Sample.find(sample.id).touch # rubocop:disable Rails/SkipsModelValidations
        new_svg(molfile)
      end
      expect(refresh(apply: true)).to eq([[sample.id, :skipped]])
      expect([sample.reload.sample_svg_file, files]).to eq([old_name, files_before])
    end
  end

  describe '.restore' do
    def restore
      described_class.restore(log).map { |result| [result.sample_id, result.status] }
    end

    it 'gives the samples their old pictures back', :aggregate_failures do
      refresh(apply: true)
      expect(restore).to eq([[sample.id, :restored]])
      expect(sample.reload.sample_svg_file).to eq(old_name)
    end

    it 'gives a sample that had no picture none again', :aggregate_failures do
      sample.update_columns(sample_svg_file: nil) # rubocop:disable Rails/SkipsModelValidations
      refresh(apply: true)
      expect(restore).to eq([[sample.id, :restored]])
      expect(sample.reload.sample_svg_file).to be_nil
    end

    it 'leaves a sample alone that got another picture since', :aggregate_failures do
      refresh(apply: true)
      sample.update_columns(sample_svg_file: 'newer.svg') # rubocop:disable Rails/SkipsModelValidations
      expect(restore).to eq([[sample.id, :skipped]])
      expect(sample.reload.sample_svg_file).to eq('newer.svg')
    end

    it 'leaves a sample alone when the old file is gone or not a plain file name', :aggregate_failures do
      refresh(apply: true)
      FileUtils.rm_f(directory.join(old_name))
      expect(restore).to eq([[sample.id, :skipped]])
      log.write(log.read.sub(old_name, "../samples/#{sample.reload.sample_svg_file}"))
      expect(restore).to eq([[sample.id, :skipped]])
    end
  end
end
