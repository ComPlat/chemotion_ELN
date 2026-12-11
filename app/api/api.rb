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

    # The browser session decides who is signed in; a login token or API token only
    # counts for requests without one (API clients, a separate frontend). A token issued
    # for another user than the session's is answered with session_mismatch, whether or
    # not it is still accepted, so the client can drop it and read the session again.
    def detect_current_user
      session_user = detect_current_user_from_session
      # a session whose account was just turned away does not fall back to a token
      return if @session_user_refused
      return detect_current_user_from_jwt || detect_current_user_from_api_token if session_user.nil?

      presented_user_id = presented_token_user_id
      if presented_user_id && presented_user_id != session_user.id
        error!({ error: 'This browser is signed in as another user.', session_mismatch: true }, 401)
      end

      session_user
    end

    # The user a token in the Authorization header was issued for: for a login token, whether
    # or not it has expired; for an API token, while it is active (not revoked).
    #
    # @return [Integer] the user id of a login token (valid signature) or of an active API token
    # @return [nil] without a token, or for a token that cannot be verified
    def presented_token_user_id
      return unless token_in_header?
      return ApiToken.authenticate(current_token)&.user_id if current_token.start_with?('chemtoken_')

      payload, = JWT.decode(current_token, Rails.application.secret_key_base, true,
                            algorithm: 'HS256', verify_expiration: false)
      payload['user_id']&.to_i if payload['purpose'] == 'login'
    rescue StandardError
      nil
    end

    # The user of this browser's session, when the account can sign in (Devise's checks:
    # active, confirmed, not locked).
    #
    # @return [User] the user of the session, when the account can be used
    # @return [nil] without a session, or for an account that cannot sign in, whose session
    #   is then signed out
    def detect_current_user_from_session
      user = ::WardenAuthentication.new(env).current_user
      return user if user.nil? || account_can_sign_in?(user)

      @session_user_refused = true
      # the user is signed out and the user's own session data dropped, so it does not
      # come back with a reactivation; the rest of the session (its CSRF token) stays for
      # the next sign in, which starts from a fresh session.
      env['warden'].logout(:user)
      USER_SESSION_KEYS.each { |key| env['rack.session']&.delete(key) }
      nil
    end

    def detect_current_user_from_jwt
      return unless token_in_header?

      decoded_token = JsonWebToken.decode(current_token, purpose: :login)
      user_id = decoded_token[:user_id]

      user = User.find(user_id)
      user if account_can_sign_in?(user)
    rescue StandardError => e
      Rails.logger.debug('Ran into an exception')
      Rails.logger.debug(e.message)
      Rails.logger.debug(e.backtrace.join("\n"))
      nil
    end

    def detect_current_user_from_api_token
      return nil unless current_token&.start_with?('chemtoken_')

      token = ApiToken.authenticate(current_token)
      return nil unless token

      token.user if account_can_sign_in?(token.user)
    rescue StandardError
      nil
    end

    # The account checks of a sign in (Devise: active, confirmed, not locked), applied to
    # every way a request is signed in: session, login token and API token.
    #
    # @param user [User] the user a session or token resolved to
    # @return [Boolean] true when the account can sign in
    def account_can_sign_in?(user)
      user.active_for_authentication? && !user.access_locked?
    end

    def current_token
      request.headers['Authorization'].split.last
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
    unless public_request?
      authenticate!
      # the client compares it with the user it has loaded, and reloads on a difference
      header 'X-Chemotion-User-Id', current_user.id.to_s
    end
  end

  # Invalid, expired or wrong-purpose tokens (OnlyOffice key, third party app link, ...)
  # are an authorisation failure, not a server error.
  rescue_from Errors::DecodeError, Errors::ExpiredSignature do
    error!('401 Unauthorized', 401)
  end

  # session data that belongs to the signed-in user (RADAR export)
  USER_SESSION_KEYS = %w[radar_collection_id radar_oauth2_state radar_access_token radar_workspaces].freeze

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

  mount Chemotion::LiteratureAPI
  mount Chemotion::CasLookupAPI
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
  mount Chemotion::MetricsAPI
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
  mount Chemotion::AdminUserAPI
  mount Chemotion::AuditEventsAPI
  mount Chemotion::ServiceStatusAPI
  mount Chemotion::TenantConfigItemAPI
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

  if Rails.env.development?
    add_swagger_documentation(info: {
                                title: 'Chemotion ELN',
                                version: '1.0',
                              })
  end
end
# rubocop:enable Metrics/ClassLength
