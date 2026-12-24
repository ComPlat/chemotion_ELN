# frozen_string_literal: true

# rubocop:disable Metrics/BlockLength
namespace :svg do
  desc 're-render SVG for molecules: ' \
       '- [which:{all|missing|openbabel},to: molecule.id(optional),to: molecule.id(optional)]; ' \
       '- updated_at tag stays unchanged; ' \
       '- missing, only reprocess when SVG file is missing; ' \
       '- openbabel: only if SVG was produced by openbabel;' \
       '- all: all SVGs are re-rendered;' \
       '- example: rake \'svg:molecule[missing]\''
  task :molecule, %i[which from to] => [:environment] do |_t, args|
    processor(model: Molecule, **args)
  end

  desc 're-render SVG for samples: [{all|missing|openbabel}, int(optional), int(optional)]'
  task :sample, %i[which from to] => [:environment] do |_t, args|
    processor(model: Sample, **args)
  end

  desc 're-render SVG for samples with surface chemistry shapes: [{dry_run|apply}, int(optional), int(optional)]; ' \
       '- dry_run (default): only shows what would change; ' \
       '- apply: stores new SVGs and keeps the old files. The log it names is for svg:surface_restore; ' \
       '- updated_at stays unchanged, and SVGs of reactions are not updated; ' \
       '- example: rake \'svg:surface_samples[dry_run]\''
  task :surface_samples, %i[mode from to] => [:environment] do |_t, args|
    mode = args[:mode].presence || 'dry_run'
    raise ArgumentError, 'Accepted modes are dry_run and apply' unless %w[dry_run apply].include?(mode)

    log = Rails.root.join('log', "surface_svg_#{Time.current.strftime('%Y%m%d%H%M%S')}.csv")
    counts = Hash.new(0)
    scope = build_scope(model: Sample, from: args[:from], to: args[:to])
    Chemotion::SurfaceSvgRefresh.new(scope, log: log).run(apply: mode == 'apply') do |result|
      counts[result.status] += 1
      puts "sample #{result.sample_id}: #{[result.status, result.detail].compact.join(' - ')}"
    end
    puts "#{mode}: #{counts.map { |status, count| "#{count} #{status}" }.join(', ').presence || 'no samples'}"
    puts "To undo: rake 'svg:surface_restore[#{log}]'" if log.exist?
  end

  desc 'undo svg:surface_samples[apply]: [log file]'
  task :surface_restore, %i[log] => [:environment] do |_t, args|
    Chemotion::SurfaceSvgRefresh.restore(args.fetch(:log)).each do |result|
      puts "sample #{result.sample_id}: #{result.status}"
    end
  end

  # rubocop:disable Metrics/AbcSize
  # rubocop:disable Metrics/PerceivedComplexity
  # rubocop:disable Metrics/CyclomaticComplexity
  def processor(**args)
    args[:which] ||= 'missing'
    message_header = build_message_header(**args)
    scope = build_scope(**args)

    scope.find_each do |element|
      # These keep their old SVG until svg:surface_samples replaces it.
      next if element.is_a?(Sample) && Chemotion::MolfilePolymerSupport.has_polymer_content?(element.molfile)

      svg_path = element.send(:full_svg_path)
      svg_file_exists = svg_path.present? && File.file?(svg_path)

      message = "🚀 #{message_header}element #{element.id}"
      puts "#{message} SVG attached\n"

      if svg_file_exists
        next if args[:which] == 'openbabel' && !File.read(svg_path).match?('Open Babel')
        next if args[:which] == 'missing'
      end

      if element.molfile.blank?
        puts "#{message} no molfile, no SVG\n"
        next
      end

      svg = Chemotion::SvgRenderer.render_svg_from_molfile(element.molfile)
      if svg.blank? || svg.match('viewBox=\"0 0 0 0\"')
        puts "❌ #{message} cannot build SVG."
        puts '--------------------------------'
        next
      end
      FileUtils.rm_f(svg_path) if svg_file_exists

      element.attach_svg(svg)
      element.save(touch: false)
      puts '--------------------------------'
    end
    puts "#{message_header}process completed."
  end
  # rubocop:enable Metrics/AbcSize
  # rubocop:enable Metrics/PerceivedComplexity
  # rubocop:enable Metrics/CyclomaticComplexity

  def build_message_header(**args)
    raise accepted_args_message unless %w[all missing openbabel].include?(args[:which])

    "Reprocessing #{args[:which] || 'missing'} #{args[:model]} SVGs: "
  end

  def accepted_args_message
    'Accepted args are: which:{all|missing|openbabel} from:integer to:integer.' \
      "Example: rake 'svg:molecule[missing, 1, 100]'"
  end

  def build_scope(**args)
    raise unless %w[Sample Molecule].include?(args[:model].to_s)

    scope = args[:model].all
    scope = scope.where(id: args[:from].to_i..) if args[:from].present?
    scope = scope.where(id: ..args[:to].to_i) if args[:to].present?
    scope
  end
end
# rubocop:enable Metrics/BlockLength
