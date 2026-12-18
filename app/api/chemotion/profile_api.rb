# frozen_string_literal: true

# rubocop: disable Style/MultilineIfModifier

module Chemotion
  class ProfileLayoutHash < Grape::Validations::Validators::Base
    def validate_param!(attr_name, params)
      raise Grape::Exceptions::Validation, params: [@scope.full_name(attr_name)],
                                           message: 'has too many entries' if params[attr_name].keys.size > 100
      params[attr_name].each do |key, val|
        raise(Grape::Exceptions::Validation, params: [@scope.full_name(attr_name)],
                                             message: 'has wrong structure') unless /\A[\w ()\-]+\Z/.match?(key.to_s)
        raise(Grape::Exceptions::Validation, params: [@scope.full_name(attr_name)],
                                             message: 'has wrong structure') unless /\d+/.match?(val.to_s)
      end
    end
  end

  # Rejects a Ketcher settings payload that is unusable as a whole (too many
  # entries or too large). Individual entries are checked by {KetcherOptionsSanitizer}.
  class KetcherOptionsHash < Grape::Validations::Validators::Base
    MAX_ENTRIES = 100
    MAX_BYTES = 16_384

    def validate_param!(attr_name, params)
      value = params[attr_name]
      return unless value.is_a?(Hash)

      raise Grape::Exceptions::Validation, params: [@scope.full_name(attr_name)],
                                           message: 'has too many entries' if value.size > MAX_ENTRIES
      raise Grape::Exceptions::Validation, params: [@scope.full_name(attr_name)],
                                           message: 'is too large' if JSON(value).bytesize > MAX_BYTES
    end
  end

  # rubocop: disable Metrics/ClassLength
  class ProfileAPI < Grape::API
    helpers do
      # Reindex a layout hash: visible (positive) entries are renumbered 1..N in
      # ascending order, hidden (negative) entries are renumbered -1..-N ordered
      # by descending value. Returns a new hash.
      def reindex_layout(layout)
        entries = layout || {}
        number_layout_side(entries, 1).merge(number_layout_side(entries, -1))
      end

      # Number one side of a layout and renumber it to +sign * (1..N)+.
      #
      # Visible means a strictly positive position; everything else, including
      # +0+, counts as hidden. A +0+ entry therefore survives the reindex as the
      # first hidden entry rather than being dropped, which is what the previous
      # +(v * sign).positive?+ test did for both signs.
      #
      # @param entries [Hash{String => Integer}] layout entries
      # @param sign [Integer] +1+ for the visible side, +-1+ for the hidden side
      # @return [Hash{String => Integer}] the entries of that side, renumbered
      def number_layout_side(entries, sign)
        side = if sign.positive?
                 entries.select { |_k, v| v.positive? }
               else
                 entries.reject { |_k, v| v.positive? }
               end
        side.sort_by { |_k, v| v * sign }
            .each_with_index
            .to_h { |(k, _v), i| [k, (i + 1) * sign] }
      end

      # Names a layout may reference: the elements this instance's
      # +config/profile_default.yml+ declares, plus any active generic element.
      #
      # The configuration file is the single source of truth for the element tab
      # layout, so an element the site removed from it is not offered. Callers
      # must skip filtering entirely when {#default_layout} is blank — see the
      # guards below.
      #
      # @return [Array<String>]
      def available_element_names
        default_layout.keys + Labimotion::ElementKlass.where(is_active: true).pluck(:name)
      end

      # Default tab layout for this instance, from +config/profile_default.yml+.
      #
      # Memoized per request: it is consulted several times per call and each
      # read deep-copies the shared configuration hash.
      #
      # @return [Hash{String => Integer}] empty when the configuration could not
      #   be loaded
      def default_layout
        @default_layout ||= Profile.default_layout
      end
    end

    resource :profiles do
      desc 'Return the profile of the current_user'
      get do
        profile = current_user.profile
        data = (profile.data || {}).deep_dup
        layout = {}
        if Rails.configuration.respond_to?(:profile_default)
          layout = Rails.configuration.profile_default&.layout&.deep_dup
        end
        templates_list = []

        layout&.each_key do |ll|
          data[ll.to_s] = layout[ll] if layout[ll].present? && data[ll.to_s].nil?
        end

        layout&.fetch(:layout, {})&.dup&.each do |element, sorting|
          data['layout'][element.to_s] = sorting if data['layout'][element.to_s].nil?
        end

        data['layout'] ||= {}

        if current_user.matrix_check_by_name('genericElement')
          new_layout = data['layout'] || {}
          Labimotion::ElementKlass.where(is_active: true).find_each do |el|
            if data['layout'] && data['layout'][el.name.to_s].nil?
              new_layout[el.name.to_s] = new_layout&.values&.min&.negative? ? new_layout.values.min - 1 : -1
            end
          end
          # The allow-list comes from profile_default.yml, so the configured
          # elements survive alongside the active generic ones. Filtering on the
          # generic names alone wiped sample/reaction/etc. out of the tab layout
          # and the "Create" menu whenever no generic element was active.
          # A blank configuration yields a blank allow-list, which would strip
          # everything, so in that case nothing is filtered at all.
          new_layout = new_layout.slice(*available_element_names) if default_layout.present?
          data['layout'] = reindex_layout(new_layout)
        end

        data.each_key do |dt|
          next if dt[0..6] != 'layout_'
          next if data[dt].blank?

          data[dt] = reindex_layout(data[dt])
        end

        folder_path = "user_templates/#{current_user.id}"
        user_templates_path = Rails.root.join('uploads', Rails.env, folder_path)
        Dir.glob("#{user_templates_path}/*.txt") do |file|
          next unless file

          if File.file?(file)
            content = File.read(file)
            content = JSON(content)
            content['props']['path'] = file
            templates_list.push(content)
          end
        end

        {
          data: data,
          show_external_name: profile.show_external_name,
          show_sample_name: profile.show_sample_name,
          show_sample_short_label: profile.show_sample_short_label,
          curation: profile.curation,
          user_templates: templates_list,
        }
      end

      desc 'update user profile'
      params do
        optional :data, type: Hash, default: {} do
          optional :layout, type: Hash, profile_layout_hash: true
          optional :layout_detail_research_plan, type: Hash, profile_layout_hash: true
          optional :layout_detail_reaction, type: Hash, profile_layout_hash: true
          optional :layout_detail_sample, type: Hash, profile_layout_hash: true
          optional :layout_detail_wellplate, type: Hash, profile_layout_hash: true
          optional :layout_detail_screen, type: Hash, profile_layout_hash: true
          optional :layout_detail_device_description, type: Hash, profile_layout_hash: true
          optional :layout_detail_vessel, type: Hash, profile_layout_hash: true
          optional :export_selection, type: Hash do
            optional :sample, type: [Boolean]
            optional :reaction, type: [Boolean]
            optional :wellplate, type: [Boolean]
          end
          optional :computed_props, type: Hash do
            optional :graph_templates, type: [Hash]
            optional :cur_template_idx, type: Integer
          end
          optional :default_structure_editor, type: String
          optional :filters, type: Hash
          optional :inbox_auto, type: Boolean
          optional :inbox_manual, type: Boolean
        end
        optional :show_external_name, type: Boolean
        optional :show_sample_name, type: Boolean
        optional :show_sample_short_label, type: Boolean
        optional :curation, type: Integer
      end
      put do
        declared_params = declared(params, include_missing: false)
        # A blank configuration yields a blank allow-list; filtering on it would
        # strip the whole layout, so in that case nothing is filtered at all.
        filter_elements = default_layout.present?
        available_elements = available_element_names
        # Find not declared generic layout details
        generic_layouts = params[:data].select do |key, _|
          key.to_s.match(/^layout_detail_.+/) && !declared_params[:data].key?(key)
        end
        if filter_elements
          generic_layouts = generic_layouts.select do |key, _|
            available_elements.include? key.delete_prefix('layout_detail_')
          end
        end
        # Set not declared generic layout details as declared
        declared_params[:data] = declared_params[:data].merge(generic_layouts)

        data = current_user.profile.data || {}
        # Only seed from the configuration when it actually holds a layout:
        # persisting a blank one would leave the user with no tabs at all.
        data['layout'] = default_layout if data['layout'].blank? && default_layout.present?
        data['layout'] ||= {}

        data['layout'] = data['layout'].select { |e| available_elements.include?(e) } if filter_elements
        data['layout'] = data['layout'].sort_by { |_k, v| v }.to_h
        if data['default_structure_editor'].nil? || data['default_structure_editor'] =~ /ketcher/i
          data['default_structure_editor'] = 'ketcher'
        end
        new_profile = { data: data.deep_merge(declared_params[:data] || {}) }
        %i[show_external_name show_sample_name show_sample_short_label curation].each do |key|
          new_profile[key] = declared_params[key] if declared_params.key?(key)
        end
        error!('profile update failed', 500) unless current_user.profile.update!(**new_profile)

        profile = current_user.profile.reload
        {
          data: profile.data.deep_dup,
          show_external_name: profile.show_external_name,
          show_sample_name: profile.show_sample_name,
          show_sample_short_label: profile.show_sample_short_label,
          curation: profile.curation,
        }
      end

      desc 'post user template'
      params do
        requires :content, type: String, desc: 'ketcher file content'
      end
      post do
        error_messages = []

        error!({ error_messages: ['Content cannot be blank'] }, 422) if params[:content].blank?

        folder_path = "user_templates/#{current_user.id}"
        complete_folder_path = Rails.root.join('uploads', Rails.env, folder_path)
        file_path = "#{complete_folder_path}/#{SecureRandom.alphanumeric(10)}.txt"
        begin
          FileUtils.mkdir_p(complete_folder_path) unless File.directory?(complete_folder_path)
          File.new(file_path, 'w') unless File.exist?(file_path)
          File.write(file_path, params[:content])

          template_attachment = Attachment.new(
            bucket: 1,
            filename: file_path,
            key: 'user_template',
            created_by: current_user.id,
            created_for: current_user.id,
            content_type: 'text/html',
            file_path: file_path,
          )
          begin
            template_attachment.save
          rescue StandardError
            error_messages.push(template_attachment.errors.to_h[:attachment]) # rubocop:disable Rails/DeprecatedActiveModelErrorsMethods
          end
          { template_details: template_attachment, error_messages: error_messages }
        rescue Errno::EACCES
          error!('Save files error!', 500)
        end
      end

      desc 'delete user template'
      params do
        requires :path, type: String, desc: 'file path of user template'
      end
      delete do
        path = params[:path]
        error!({ error_messages: ['path cannot be blank'] }, 422) if path.empty?
        FileUtils.rm_f(path)
        { status: true }
      end

      desc 'get user profile editor ketcher 2 setting options'
      get 'editors/ketcher-options' do
        file_path = "ketcher-optns/#{current_user.id}.json"
        complete_folder_path = Rails.root.join('uploads', Rails.env, file_path)
        error_messages = []

        if File.exist?(complete_folder_path)
          begin
            # Shape check only: files from before the validation are cleaned, but a
            # per-key rule lagging behind a Ketcher upgrade never deletes a stored setting.
            settings, = KetcherOptionsSanitizer.call(JSON.parse(File.read(complete_folder_path)), strict: false)
            { status: true, settings: settings }
          rescue StandardError => e
            error_messages.push('Issues with reading settings file', e.message)
            { status: false, error_messages: error_messages.flatten }
          end
        else
          { status: true, settings: {}, message: 'Settings file not found, using default settings' }
        end
      end

      desc 'update user profile editor ketcher 2 setting options'
      params do
        requires :data, type: Hash, ketcher_options_hash: true, desc: 'data structure for ketcher options'
      end
      put 'editors/ketcher-options' do
        error_messages = []
        folder_path = 'ketcher-optns'
        complete_folder_path = Rails.root.join('uploads', Rails.env, folder_path)
        file_path = "#{complete_folder_path}/#{current_user.id}.json"
        tmp_path = "#{file_path}.#{SecureRandom.hex(6)}.tmp"
        begin
          settings, dropped_keys = KetcherOptionsSanitizer.call(params[:data])
          # The settings file is the only store: GET reads it back directly. Write a
          # temp file and rename it, so a concurrent GET never reads a partial file.
          FileUtils.mkdir_p(complete_folder_path)
          File.write(tmp_path, JSON(settings))
          File.rename(tmp_path, file_path)
          { status: true, message: 'Ketcher options updated successfully', dropped_keys: dropped_keys }
        rescue StandardError => e
          error_messages.push(e.message)
          error!({ status: false, error_messages: error_messages.flatten }, 500)
        ensure
          FileUtils.rm_f(tmp_path)
        end
      end
    end
  end
  # rubocop: enable Metrics/ClassLength
end
# rubocop: enable Style/MultilineIfModifier
