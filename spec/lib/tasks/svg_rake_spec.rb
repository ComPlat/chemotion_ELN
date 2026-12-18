# frozen_string_literal: true

require 'rails_helper'
require 'rake'

RSpec.describe 'svg rake tasks' do # rubocop:disable RSpec/DescribeClass
  let(:rake) { Rake::Application.new }
  let(:refresh) { instance_double(Chemotion::SurfaceSvgRefresh, run: nil) }

  around do |example|
    previous = Rake.application
    Rake.application = rake
    example.run
    Rake.application = previous
  end

  before do
    Rake::Task.define_task(:environment)
    load Rails.root.join('lib/tasks/svg.rake')
    allow(Chemotion::SurfaceSvgRefresh).to receive(:new).and_return(refresh)
  end

  def run(name, *args)
    expect { rake[name].invoke(*args) }.to output.to_stdout
  end

  describe 'svg:surface_samples' do
    it 'is a dry run unless told otherwise' do
      run('svg:surface_samples')
      expect(refresh).to have_received(:run).with(apply: false)
    end

    it 'changes the samples with "apply"' do
      run('svg:surface_samples', 'apply')
      expect(refresh).to have_received(:run).with(apply: true)
    end

    it 'does nothing for another word' do
      expect { rake['svg:surface_samples'].invoke('aply') }.to raise_error(ArgumentError, /dry_run/)
    end
  end

  describe 'svg:sample' do
    let(:picture) { Rails.public_path.join('images', 'samples', "#{SecureRandom.hex(64)}.svg") }
    let(:shapes) { Rails.root.join('spec/fixtures/surface_chemistry/pure.mol').read }

    after { FileUtils.rm_f(picture) }

    it 'leaves drawings with shapes to svg:surface_samples, which keeps the old picture' do
      allow(Chemotion::SurfaceSvgComposer).to receive(:render).and_return('<svg viewBox="0 0 9 9"><image/></svg>')
      sample = create(:sample, creator: create(:person), molecule: create(:molecule), molfile: shapes)
      FileUtils.rm_f(Rails.public_path.join('images', 'samples', sample.sample_svg_file))
      File.write(picture, '<svg>old</svg>')
      sample.update_columns(sample_svg_file: picture.basename.to_s) # rubocop:disable Rails/SkipsModelValidations
      run('svg:sample', 'all', sample.id, sample.id)
      expect([picture.exist?, sample.reload.sample_svg_file]).to eq([true, picture.basename.to_s])
    end
  end
end
