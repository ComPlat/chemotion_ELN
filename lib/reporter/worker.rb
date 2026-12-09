# frozen_string_literal: true

module Reporter
  class Worker
    DOCX_TYP = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
    XLSX_TYP = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    CSV_TYP = 'text/csv'
    HTML_TYP = 'text/html'
    GENERATION_FAILED = 'Report could not be generated.'

    def initialize(args)
      @report = args[:report]
      @author = User.find(@report.author_id)
      @ext = args[:ext] || 'docx'
      @file_name = @report.file_name
      @spl_settings = @report.sample_settings
      @rxn_settings = @report.reaction_settings
      @si_rxn_settings = @report.si_reaction_settings
      @configs = @report.configs
      @img_format = @report.img_format
      @template_path = args[:template_path]
      @mol_serials = @report.mol_serials
      @std_rxn = args[:std_rxn] || false
      init_specific_variable
    end

    # Failures are recorded on the report instead of raised: a retry would repeat the
    # whole render and leave the archive list waiting in the meantime.
    def process
      generate
    rescue Docx::Parts::MemoryLimitExceeded => e
      report_failure(e.message)
    rescue StandardError => e
      Rails.logger.error("Report #{@report.id}: #{e.class}: #{e.message}\n#{Array(e.backtrace).first(20).join("\n")}")
      report_failure(GENERATION_FAILED) unless @report.generated_at
    end

    private

    def generate
      parts = Docx::Parts.new
      offsets = Hash.new(0)
      Tempfile.create('report') do |file|
        format = parts.write(@report.objects, @file_name, file.path) do |tags, path|
          render_part(tags, offsets, parts, path)
        end
        if format == :zip
          @full_filename = "#{@file_name}.zip"
          @typ = 'application/zip'
        end
        create_attachment(file)
      end
    end

    def report_failure(reason)
      @report.update!(generation_error: reason)
      Rails.logger.warn("Report #{@report.id}: #{reason}")
      channel = Channel.find_by(subject: Channel::REPORT_GENERATOR_NOTIFICATION)
      return unless channel

      Message.create_msg_notification(
        channel_id: channel.id, message_from: @author.id,
        message_content: { data: "#{@file_name}: #{reason}", level: 'error', report_id: @report.id,
                           action: 'ReportActions.updateProcessQueue' }
      )
    end

    def init_specific_variable
      @full_filename = "#{@file_name}.docx"
      @typ = DOCX_TYP
    end

    def render_part(tags, offsets, parts, path)
      context = ActiveRecord::Base.uncached { substance(extract(tags), offsets) }
      parts.check_memory!
      Sablon.template(@template_path).render_to_file(path, context)
    end

    def create_attachment(tmp)
      ActiveRecord::Base.transaction do
        @report.attachments.create!(
          filename: @full_filename,
          key: File.basename(tmp.path),
          file_path: tmp.path,
          created_by: @author.id,
          created_for: @author.id,
          content_type: @typ,
          # Generated archives aren't dataset ZIPs for the NMR converter.
          con_state: Labimotion::ConState::NONE,
        )

        @report.update!(generated_at: Time.zone.now, generation_error: nil)
      end

      Message.create_msg_notification(
        channel_subject: Channel::REPORT_GENERATOR_NOTIFICATION,
        data_args: { report_name: @full_filename }, message_from: @author.id,
        report_id: @report.id
      )
    end

    def user_ids
      @author.group_ids + [@author.id]
    end

    def extract(objects)
      records = objects.group_by { |tag| tag.fetch('type') }.to_h do |type, tags|
        [type, report_scope(type).where(id: tags.pluck('id')).index_by { |record| record.id.to_s }]
      end
      objects.filter_map do |object|
        # Elements deleted after the report was queued are skipped.
        instance = records.dig(object.fetch('type'), object.fetch('id').to_s)
        # Defense in depth: the report endpoints already authorize objTags, but a stored
        # `objects` list must never render an element the author cannot read.
        next unless instance && ElementPolicy.new(@author, instance).read?

        entity_class = instance.is_a?(Sample) ? Entities::SampleReportEntity : Entities::ReactionReportEntity
        entity_class.new(
          instance,
          current_user: @author,
          detail_levels: ElementDetailLevelCalculator.new(user: @author, element: instance).detail_levels,
        ).serializable_hash
      end
    end

    def report_scope(type)
      case type.downcase
      when 'sample'
        Sample.preload(:collections, :molecule, :container)
      when 'reaction'
        Reaction.preload(:collections, :container, :reactions_reactant_sbmm_samples, **material_preloads)
      else
        raise ArgumentError, 'Unsupported report object type'
      end
    end

    def material_preloads
      %i[reactions_product_samples reactions_starting_material_samples reactions_solvent_samples
         reactions_purification_solvent_samples reactions_reactant_samples].index_with do
        { sample: %i[molecule container] }
      end
    end

    def contents(objects, offsets, section = :objects, **)
      offset = offsets[section]
      offsets[section] += objects.size
      Docx::Document.new(
        objs: objects,
        index_offset: offset,
        spl_settings: @spl_settings,
        rxn_settings: @rxn_settings,
        si_rxn_settings: @si_rxn_settings,
        configs: @configs,
        img_format: @img_format,
        std_rxn: @std_rxn,
        **,
      ).convert
    end

    def substance(objects, offsets)
      {
        date: Time.zone.now.strftime('%d.%m.%Y'),
        author: @author.name.to_s,
        spl_settings: @spl_settings,
        rxn_settings: @rxn_settings,
        si_rxn_settings: @si_rxn_settings,
        configs: @configs,
        objs: contents(objects, offsets),
      }
    end

    def prism(objs)
      objs.reject { |obj| obj[:type] == 'sample' }.partition { |obj| obj[:role] != 'gp' }
    end
  end
end
