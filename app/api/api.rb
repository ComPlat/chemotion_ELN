# frozen_string_literal: true

# module API
require 'grape-entity'
require 'grape-swagger'

# rubocop:disable Metrics/ClassLength -- one `mount` per API resource; length tracks resource
# count, not complexity.
class API < Grape::API
  include LogidzeModule

  format :json
  prefix :api
  version 'v1'

  # TODO: needs to be tested,
  # source: http://funonrails.com/2014/03/api-authentication-using-devise-token/
  helpers do # rubocop:disable Metrics/BlockLength
    def present(*args)
      options = args.many? ? args.extract_options! : {}

      options[:current_user] = current_user

      super(*args, options)
    end

    def current_user
      @current_user ||= detect_current_user
    end

    def detect_current_user
      detect_current_user_from_session || detect_current_user_from_api_token || detect_current_user_from_jwt
    end

    # @return [User] the user of the session, when the account can be used
    # @return [nil] without a session, or for an account that cannot sign in, whose
    #   session is then signed out
    def detect_current_user_from_session
      user = ::WardenAuthentication.new(env).current_user
      return user if user.nil? || user.active_for_authentication?

      env['warden'].logout(:user)
      %w[radar_collection_id radar_oauth2_state radar_access_token].each { |key| env['rack.session']&.delete(key) }
      nil
    end

    def detect_current_user_from_jwt
      return unless token_in_header?

      Usecases::Authentication::LoginToken.user_for(current_token)
    rescue StandardError
      nil
    end

    def detect_current_user_from_api_token
      return nil unless current_token&.start_with?('chemtoken_')

      token = ApiToken.authenticate(current_token)
      return nil unless token

      token.user if token.user&.token_access_allowed?
    rescue StandardError
      nil
    end

    def current_token
      request.headers['Authorization'].split.last if token_in_header?
    end

    def token_in_header?
      request.headers['Authorization'].present?
    end

    def user_ids
      @user_ids ||= current_user ? (current_user.group_ids + [current_user.id]) : [0]
    end

    def authenticate!
      error!('401 Unauthorized', 401) unless current_user
    end

    def public_request?
      request.path.start_with?(
        '/api/v1/authentication/',
        '/api/v1/public/',
        '/api/v1/ketcher/layout',
        '/api/v1/gate/receiving',
        '/api/v1/gate/ping',
      )
    end

    def cache_key(search_method, arg, molfile, collection_id, molecule_sort, opt) # rubocop:disable Metrics/ParameterLists
      molecule_sort = molecule_sort == 1
      inchikey = Chemotion::OpenBabelService.inchikey_from_molfile molfile

      [
        latest_updated,
        search_method,
        arg,
        inchikey,
        collection_id,
        molecule_sort,
        opt,
      ]
    end

    def to_snake_case_key(key)
      key.to_s.underscore.to_sym
    end

    def to_rails_snake_case(val)
      case val
      when Array
        val.map { |v| to_rails_snake_case(v) }
      when Hash
        Hash[val.map { |k, v| [to_snake_case_key(k), to_rails_snake_case(v)] }] # rubocop:disable Style/HashConversion
      else
        val
      end
    end

    def to_camelcase_key(key)
      key.to_s.camelcase(:lower).to_sym
    end

    def to_json_camel_case(val)
      case val
      when Array
        val.map { |v| to_json_camel_case(v) }
      when Hash
        Hash[val.map { |k, v| [to_camelcase_key(k), to_json_camel_case(v)] }] # rubocop:disable Style/HashConversion
      else
        val
      end
    end
  end

  before do
    authenticate! unless public_request?
  end

  # Invalid, expired or wrong-purpose tokens (editor key, third party app link, ...)
  # are an authorisation failure, not a server error.
  rescue_from Errors::DecodeError, Errors::ExpiredSignature do
    error!('401 Unauthorized', 401)
  end

  # desc: whitelisted tables and columns for advanced_search
  WL_TABLES = {
    'samples' => %w[
      name short_label external_label xref content is_top_secret decoupled
      stereo boiling_point melting_point density molarity_value target_amount_value
      description location purity solvent inventory_sample sum_formula molecular_mass
      dry_solvent
    ],
    'reactions' => %w[
      name short_label status conditions rxno content temperature duration
      role reaction_type purification tlc_solvents tlc_description rf_value dangerous_products
      plain_text_description plain_text_observation
    ],
    'wellplates' => %w[name short_label readout_titles content plain_text_description],
    'screens' => %w[name collaborator requirements conditions result content plain_text_description],
    'research_plans' => %w[name body content],
    'elements' => %w[name short_label],
    'device_descriptions' => %w[
      name short_label device_class device_class_detail operation_mode device_type_name device_type_id
      device_type_id_type
      vendor_device_name vendor_device_id serial_number vendor_company_name vendor_id vendor_id_type general_tags
      version_number version_installation_start_date version_installation_end_date version_doi version_doi_url
      operators owner_institution owner_email owner_id owner_id_type university_campus institute building room
      inventory_id alternative_identifier infrastructure_assignment access_options access_comments setup_descriptions
      application_name application_version vendor_url ontologies planned_maintenance unexpected_maintenance
      software data_formats data_storage_locations instrument_web_page
    ],
    'sequence_based_macromolecule_samples' => %w[
      name function_or_application obtained_by supplier concentration_value molarity_value activity_per_volume_value
      activity_per_mass_value formulation purity purity_detection purification_method organism taxon_id strain tissue
    ],
  }.freeze

  TARGET = Rails.env.production? ? 'https://www.chemotion-repository.net/' : 'http://localhost:3000/'

  # TODO: unify ELEMENTS and ELEMENT_CLASS. ELEMENTS is only used to iterate over ELEMENT_CLASS, which can be simply
  #       replaced by ELEMENT_CLASS.keys if required
  ELEMENTS = %w[
    research_plan screen wellplate reaction sample cell_line device_description
    sequence_based_macromolecule_sample vessel
  ].freeze

  ELEMENT_CLASS = {
    'research_plan' => ResearchPlan,
    'screen' => Screen,
    'wellplate' => Wellplate,
    'reaction' => Reaction,
    'sample' => Sample,
    'cell_line' => CelllineSample,
    'device_description' => DeviceDescription,
    'vessel' => Vessel,
    'sequence_based_macromolecule_sample' => SequenceBasedMacromoleculeSample,
  }.freeze

  mount Chemotion::LlmSettingsAPI
  mount Chemotion::LlmProvidersAPI
  mount Chemotion::AdminLlmAPI
  mount Chemotion::AdminLlmProvidersAPI
  mount Chemotion::LlmTasksAPI
  mount Chemotion::LiteratureAPI
  mount Chemotion::CasLookupAPI
  mount Chemotion::MofAPI
  mount Chemotion::ContainerAPI
  mount Chemotion::MoleculeAPI
  mount Chemotion::CollectionAPI
  mount Chemotion::SampleAPI
  mount Chemotion::ReactionAPI
  mount Chemotion::WellplateAPI
  mount Chemotion::ResearchPlanAPI
  mount Chemotion::ResearchPlanMetadataAPI
  mount Chemotion::ScreenAPI
  mount Chemotion::UserAPI
  mount Chemotion::GroupAPI
  mount Chemotion::UserLabelAPI
  mount Chemotion::ReactionSvgAPI
  mount Chemotion::PermissionAPI
  mount Chemotion::SuggestionAPI
  mount Chemotion::SearchAPI
  mount Chemotion::ReportAPI
  mount Chemotion::AttachmentAPI
  mount Chemotion::PublicAPI
  mount Chemotion::ProfileAPI
  mount Chemotion::CodeLogAPI
  mount Chemotion::InboxAPI
  mount Chemotion::GateAPI
  mount Chemotion::ElementAPI
  mount Chemotion::ExplorerAPI
  mount Chemotion::ChemSpectraAPI
  mount Chemotion::InstrumentAPI
  mount Chemotion::MessageAPI
  mount Chemotion::AdminAPI
  mount Chemotion::AdminAffiliationAPI
  mount Chemotion::AdminUserAPI
  mount Chemotion::AdminInfoSupportAPI
  mount Chemotion::EditorAPI
  mount Chemotion::UiAPI
  mount Chemotion::OlsTermsAPI
  mount Chemotion::PredictionAPI
  mount Chemotion::ComputeTaskAPI
  mount Chemotion::TextTemplateAPI
  mount Chemotion::ReportTemplateAPI
  mount Chemotion::PrivateNoteAPI
  mount Chemotion::NmrdbAPI
  mount Chemotion::MeasurementsAPI
  mount Chemotion::AttachableAPI
  mount Chemotion::SampleTaskAPI
  mount Chemotion::ThirdPartyAppAPI
  mount Chemotion::CalendarEntryAPI
  mount Chemotion::CommentAPI
  mount Chemotion::CellLineAPI
  # Must precede Labimotion::LabimotionAPI: it overrides three converter routes
  # the gem cannot serve, and Grape cascades the rest through to the gem.
  mount Chemotion::ConverterAPI
  mount Labimotion::LabimotionAPI
  mount Chemotion::InventoryAPI
  mount Chemotion::AffiliationAPI
  mount Chemotion::AdminDeviceAPI
  mount Chemotion::AdminDeviceMetadataAPI
  mount Chemotion::ChemicalAPI
  mount Chemotion::DeviceDescriptionAPI
  mount Chemotion::VersionAPI
  mount Chemotion::ComponentAPI
  mount Chemotion::VesselAPI
  mount Chemotion::SequenceBasedMacromoleculeAPI
  mount Chemotion::SequenceBasedMacromoleculeSampleAPI
  mount Chemotion::CollectionShareAPI
  mount Chemotion::CollectionElementsAPI
  mount Chemotion::AuthenticationAPI

  if Rails.env.development?
    add_swagger_documentation(info: {
                                title: 'Chemotion ELN',
                                version: '1.0',
                              })
  end
end
# rubocop:enable Metrics/ClassLength
