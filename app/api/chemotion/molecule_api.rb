module Chemotion
  # rubocop:disable Metrics/ClassLength
  class MoleculeAPI < Grape::API
    include Grape::Kaminari

    # Per-phase HTTP bound for the inline PubChem lookup below. Deliberately short: this runs
    # while a user waits for a structure they just drew, and a miss costs nothing — the
    # PubchemLookupJob scheduled alongside it covers the molecule anyway.
    SYNC_ENRICH_TIMEOUT = 0.5

    helpers do
      # Attempts enrichment inline so the response carries the name, then hands the molecule to
      # {PubchemLookupJob}.
      #
      # The endpoints pass +defer_pubchem_lookup: true+ and schedule here instead of leaving it
      # to Molecule's +after_create_commit+. Ordering is the reason: that callback fires at
      # commit, which on these endpoints is *before* this method runs, so a worker could reserve
      # the job and ask PubChem the same question the inline call is already asking. Enqueuing
      # afterwards means the job always observes whatever the inline attempt wrote, and
      # {PubchemLookupJob#enrich_and_fetch_lcss} deterministically skips the half already done.
      #
      # The job is not redundant when the inline attempt succeeds. +#enrich_from_pubchem+ writes
      # the cid and names and never fetches LCSS, so the job's remaining half is the GHS data.
      # It is also the fallback for the case the 0.5 s bound is built to expect: a timeout is
      # +:unavailable+, which by design writes nothing, and the job is then what enriches the
      # molecule at all.
      #
      # Only a molecule this request *created* is scheduled. A found molecule has already been
      # through this once, when it was created, so its lookup has run at least once — and if it
      # is still unenriched, the sweep's pending scope already covers it.
      #
      # @param molecule [Molecule, nil]
      # @return [void]
      def enrich_and_schedule_pubchem(molecule)
        return if molecule.blank?
        # find_or_create_dummy takes no defer_pubchem_lookup, so the placeholder keeps its own
        # after_create_commit and must not be scheduled a second time here. It is not a
        # structure, so there is nothing to enrich either.
        return if molecule.inchikey == 'DUMMY'

        created = molecule.previously_new_record?
        molecule.enrich_from_pubchem(timeout: SYNC_ENRICH_TIMEOUT) if molecule.enrichable?
        Molecule.schedule_pubchem_lookup_for([molecule.id]) if created
      end
    end

    resource :molecules do
      namespace :sf do
        desc 'Return SciFinder-n API'
        params do
          requires :str, type: String, desc: 'escaped structure string'
          requires :search, type: String, desc: 'search for'
          requires :ctype, type: String, desc: 'content Type of structure being searched', values: %w[x-cdxml x-mdl-molfile x-mdl-rxnfile]
        end
        post do
          sfc = ScifinderNCredential.find_by(created_by: current_user.id)
          token = sfc&.issued_token
          if token.blank?
            return { errors: ['SciFinder-n token missing or expired. Go to Account & Profile and get a new token.'] }
          end

          begin
            Chemotion::ScifinderNService.provider_search(params[:search], params[:str], params[:ctype], token)
          rescue StandardError => e
            { errors: ["#{e}. Go to Account & Profile and try to get the token again."] }
          end
        end
      end

      namespace :smiles do
        desc 'Return molecule by SMILES'
        params do
          requires :smiles, type: String, desc: 'Input SMILES'
          optional :svg_file, type: String, desc: 'Molecule svg file'
          optional :layout, type: String, desc: 'Molecule molfile layout'
          optional :editor, type: String, desc: 'SVGProcessor', default: 'ketcher'
        end
        post do
          smiles = params[:smiles]
          svg = params[:svg_file]

          babel_info = OpenBabelService.molecule_info_from_structure(smiles, 'smi')
          inchikey = babel_info[:inchikey]
          return {} if inchikey.blank?
          molecule = Molecule.find_by(inchikey: inchikey, is_partial: false, sum_formular: babel_info[:formula])
          unless molecule
            molfile = babel_info[:molfile] if babel_info
            begin
              rd_mol = RdkitExtensionService.smiles_to_ctab(smiles)
            rescue StandardError => e
              Rails.logger.error ["with smiles: #{smiles}", e.message, *e.backtrace].join($INPUT_RECORD_SEPARATOR)
            end
            if rd_mol.nil?
              begin
                pc_mol = Chemotion::PubchemService.molfile_from_smiles(smiles)
                pc_mol = Chemotion::OpenBabelService.molfile_clear_hydrogens(pc_mol) unless pc_mol.nil?
                molfile = pc_mol unless pc_mol.nil?
              rescue StandardError => e
                Rails.logger.error ["with smiles: #{smiles}", e.message, *e.backtrace].join($INPUT_RECORD_SEPARATOR)
              end
            else
              molfile = rd_mol
            end
            return {} unless molfile
            # **babel_info rather than passing the hash positionally: the signature takes it as
            # keyword rest, so a bare hash relies on Ruby 2.7's hash-to-keywords conversion and
            # would raise ArgumentError on 3.0+.
            molecule = Molecule.find_or_create_by_molfile(molfile, defer_pubchem_lookup: true, **babel_info)
            molecule = Molecule.find_or_create_dummy if molecule.blank?
          end
          return unless molecule

          # Outside any transaction and after the create has committed, so this cannot widen
          # the create race the async deferral was introduced to close.
          enrich_and_schedule_pubchem(molecule)

          svg_digest = "#{molecule.inchikey}#{Time.now}"
          if svg.present?
            svg_process = SVG::Processor.new.structure_svg(params[:editor], svg, svg_digest)
          else
            svg_process = SVG::Processor.new.generate_svg_info('samples', svg_digest)
            svg_file_src = Rails.public_path.join('images', 'molecules', molecule.molecule_svg_file)
            if File.exist?(svg_file_src)
              if svg.nil? || svg&.include?('Open Babel')
                svg = Molecule.svg_reprocess(svg, molecule.molfile)
                if svg
                  svg_process = SVG::Processor.new.structure_svg('ketcher', svg, svg_digest, true)
                  FileUtils.cp(svg_process[:svg_file_path], svg_file_src)
                end
              else
                FileUtils.cp(svg_file_src, svg_process[:svg_file_path])
              end
            end
          end
          temp_svg = File.exist?(svg_process[:svg_file_path]) ? svg_process[:svg_file_name] : nil
          Entities::MoleculeEntity.represent(molecule, temp_svg: temp_svg, ob_log: babel_info[:ob_log])
        end
      end

      namespace :compute do
        desc 'Compute molecule by SMILES'
        params do
          requires :sampleId, type: Integer, desc: 'Sample ID'
        end

        post do
          app_config = AppConfig.new
          uid = current_user.id
          server = app_config.get_value('compute_config.server')
          hmac_secret = app_config.get_value('compute_config.hmac_secret')
          allowed_uids = app_config.get_value('compute_config.allowed_uids')
          error!('Compute service is not configured', 503) if server.nil? || hmac_secret.nil?
          error!('401 Unauthorized', 401) unless allowed_uids.include?(uid)

          sample = Sample.find(params[:sampleId])
          error!(204) if sample.nil?

          cp = ComputedProp.new
          cp.status = 0
          cp.sample_id = sample.id
          cp.molecule_id = sample.molecule.id
          cp.creator = uid
          cp.save!

          if cp.status == 'pending'
            options = {
              timeout: 10,
              headers: { 'Content-Type' => 'application/json' },
              body: {
                hmac_secret: hmac_secret,
                smiles: sample.molecule_cano_smiles,
                compute_id: cp.id
              }.to_json
            }

            req = HTTParty.post(server, options)
            cp.task_id = req.parsed_response["taskID"] if req.created?
            cp.status = 'pending'
          end

          cp.save!

          Message.create_msg_notification(
            channel_subject: Channel::COMPUTED_PROPS_NOTIFICATION,
            message_from: uid,
            data_args: { sample_id: sample.id, status: 'started' },
            cprop: cp, level: 'info'
          )
        end
      end

      namespace :decouple do
        desc 'decouple from molecule'
        params do
          optional :molfile, type: String, desc: 'molfile'
          optional :svg_name, type: String, desc: 'original svg filename'
          requires :decoupled, type: Boolean, desc: 'decouple from molecule'
        end
        post do
          molfile = params[:molfile]
          svg_name = params[:svg_name]
          decoupled = params[:decoupled]

          if decoupled && molfile.blank?
            molecule = Molecule.find_or_create_dummy
            ob = ''
          else
            molecule = Molecule.find_or_create_by_molfile(molfile, defer_pubchem_lookup: true)
            molecule = Molecule.find_or_create_dummy if molecule.blank?
            ob = molecule&.ob_log
          end
          # See the note on the smiles endpoint.
          enrich_and_schedule_pubchem(molecule)
          molecule&.attributes&.merge(temp_svg: svg_name, ob_log: ob)

          present molecule, with: Entities::MoleculeEntity
        end
      end

      namespace :molecular_weight do
        desc 'Calculate the molecular mass from the molecular_formula for decoupled sample'
        params do
          requires :molecular_formula, type: String, desc: 'Molecular formula of decoupled sample'
        end
        get do
          formula = params[:molecular_formula]
          SumFormula.new(formula).molecular_weight
        rescue StandardError => e
          Rails.logger.error ["with formula: #{formula}", e.message, *e.backtrace].join($INPUT_RECORD_SEPARATOR)
          0.0
        end
      end

      desc 'Return molecule by Molfile'
      params do
        requires :molfile, type: String, desc: 'Molecule molfile'
        optional :svg_file, type: String, desc: 'Molecule svg file'
        optional :editor, type: String, desc: 'SVGProcessor'
        optional :decoupled, type: Boolean, desc: 'Is decoupled sample?', default: false
      end
      post do
        svg = params[:svg_file]
        molfile = params[:molfile]
        decoupled = params[:decoupled]
        molecule = if decoupled
                     Molecule.find_or_create_dummy
                   else
                     Molecule.find_or_create_by_molfile(molfile, defer_pubchem_lookup: true)
                   end
        molecule = Molecule.find_or_create_dummy if molecule.blank?
        # See the note on the smiles endpoint.
        enrich_and_schedule_pubchem(molecule)
        ob = molecule&.ob_log
        svg_digest = "#{molecule.inchikey}#{Time.zone.now}"

        if svg.present? && svg.include?('epam-ketcher-ssc')
          svg = KetcherService::SVGProcessor.clean_and_trim_svg(svg) || svg
          svg_process = SVG::Processor.new.structure_svg('ketcher_epam', svg, svg_digest, true)
        else
          # Molfile has an actual PolymersList payload -> use Indigo first; else Ketcher first; fallback to OpenBabel.
          # NB: has_polymer_content? (not has_polymers_list_tag?) -- Ketcher also emits an empty
          # "> <PolymersList>" tag for ordinary, non-polymer structures, which must not be forced
          # through Indigo with polymer-specific rendering options.
          svg_service = Chemotion::MolfilePolymerSupport.has_polymer_content?(molfile) ? 'indigo' : 'ketcher'
          svg = Molecule.svg_reprocess(nil, molfile, service: svg_service)
          return error!('Failed to generate SVG from molfile', 422) if svg.blank?

          svg_process = SVG::Processor.new.structure_svg('ketcher', svg, svg_digest, true)
        end
        molecule&.attributes&.merge(temp_svg: svg_process[:svg_file_name], ob_log: ob)
        Entities::MoleculeEntity.represent(molecule, temp_svg: svg_process[:svg_file_name], ob_log: ob)
      end

      desc 'return CAS of the molecule'
      params do
        requires :inchikey, type: String, desc: 'Molecule inchikey'
      end
      get :cas do
        inchikey = params[:inchikey]
        molecule = Molecule.find_by(inchikey: inchikey)
        molecule.load_cas if molecule

        present molecule, with: Entities::MoleculeEntity
      end

      desc 'return names of the molecule'
      params do
        requires :id, type: String, desc: 'Molecule id'
        optional :new_name, type: String, desc: 'New molecule_name'
      end
      get :names do
        id = params[:id]
        new_name = params[:new_name]

        mol = Molecule.find_by(id: id)
        return [] if mol.blank?

        user_id = current_user.id
        mol.create_molecule_name_by_user(new_name, user_id) if new_name.present?

        molecules = mol.molecule_names.map do |mn|
          { value: mn.id, label: mn.name, desc: mn.description, mid: mn.molecule_id }
        end

        { molecules: molecules }
      end

      desc 'return molecule by InChiKey'
      params do
        requires :inchikey, type: String, desc: 'InChiKey of molecule'
      end
      post :inchikey do
        molecule = Molecule.find_by(inchikey: params[:inchikey])
        present molecule, with: Entities::MoleculeEntity, root: 'molecule'
      rescue StandardError => e
        return {}
      end

      desc 'delete a molecule name'
      params do
        requires :id, type: Integer, desc: 'id of molecule name'
      end
      post :delete_name do
        error!('Unauthorized to delete molecule name!', 401) unless current_user&.molecule_editor
        mn = MoleculeName.find(params[:id])
        mn.destroy! if mn.present?
      rescue StandardError => e
        return {}
      end

      desc 'create or update a molecule name'
      params do
        requires :id, type: Integer, desc: 'id of molecule'
        requires :name_id, type: Integer, desc: 'id of molecule name'
        requires :name, type: String, desc: 'name of molecule name'
        requires :description, type: String, desc: 'description of molecule name'
      end
      post :save_name do
        error!('Unauthorized to delete molecule name!', 401) unless current_user&.molecule_editor

        if params[:name_id] == -1
          molecule_name = MoleculeName.create!(
            molecule_id: params[:id],
            user_id: current_user.id,
            description: "#{params[:description]} #{current_user.id}",
            name: params[:name],
          )
        else
          molecule_name = MoleculeName.find(params[:name_id])
          molecule_name.update!(name: params[:name]) if molecule_name.present?
        end
        present molecule_name, with: Entities::MoleculeNameEntity
      rescue StandardError => e
        return {}
      end

      desc 'return svg path'
      params do
        requires :id, type: Integer, desc: 'Molecule ID'
        requires :svg_file, type: String, desc: 'SVG raw file'
        requires :is_chemdraw, type: Boolean, desc: 'is chemdraw file?'
      end
      post :svg do
        svg = params[:svg_file]
        processor = if params[:is_chemdraw]
                      Chemotion::ChemdrawSvgProcessor.new(svg)
                    else
                      KetcherService::SVGProcessor.new(svg)
                    end
        svg = processor.centered_and_scaled_svg
        molecule = Molecule.find(params[:id])
        molecule.attach_svg(svg)
        { svg_path: molecule.molecule_svg_file }
      rescue StandardError => e
        return { msg: { level: 'error', message: e } }
      end

      desc 'Render SVG from molfile using fallback chain (Indigo -> Ketcher -> OpenBabel) and save to molecule'
      params do
        requires :molfile, type: String, desc: 'Molecule molfile'
      end
      post :render_svg do
        molfile = params[:molfile]
        # Find or create molecule from molfile
        molecule = Molecule.find_or_create_by_molfile(molfile)
        return { success: false, error: 'Failed to find or create molecule' } if molecule.blank?

        # Render SVG using fallback chain: Indigo -> Ketcher -> OpenBabel
        # This already returns processed (centered and scaled) SVG
        processed_svg = Chemotion::SvgRenderer.render_svg_from_molfile(molfile)
        return { success: false, error: 'Failed to render SVG: All rendering services failed' } if processed_svg.blank?

        # Save SVG to molecule's file path (updates molecule_svg_file)
        molecule.attach_svg(processed_svg)
        molecule.save
        {
          success: true,
          molecule_svg_file: molecule.molecule_svg_file,
          svg_path: "/images/molecules/#{molecule.molecule_svg_file}",
        }
      rescue StandardError => e
        Rails.logger.error("Error rendering SVG: #{e.message}")
        Rails.logger.error(e.backtrace.join("\n")) if e.backtrace
        { success: false, error: e.message }
      end

      desc 'update molfile and svg of molecule'
      params do
        requires :id, type: Integer, desc: 'Molecule ID'
        requires :molfile, type: String, desc: 'Molecule molfile'
        requires :svg_file, type: String, desc: 'Molecule svg file'
      end
      post :editor do
        error!({ msg: { level: 'error', message: '401 Unauthorized' } }, 401) unless current_user&.molecule_editor
        molecule = Molecule.find(params[:id])
        babel_info = Chemotion::OpenBabelService.molecule_info_from_molfile(params[:molfile])
        inchikey = babel_info && babel_info[:inchikey]
        return { msg: { level: 'error', message: 'The InChIKey will be changed to ' + inchikey.to_s + ' . Record update failed!' } } unless inchikey.present? && molecule.inchikey == inchikey

        molecule.molfile = params[:molfile]
        molecule.molecule_svg_file = params[:svg_file]
        molecule.save!
        return { msg: { level: 'info', message: 'Record updated successfully!' }, molecule: molecule }
      rescue StandardError => e
        return { msg: { level: 'error', message: e } }
      end
    end
  end
  # rubocop:enable Metrics/ClassLength
end
