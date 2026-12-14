# rubocop:disable Metrics/BlockLength, Layout/LineLength, Style/FrozenStringLiteralComment
#
Rails.application.routes.draw do
  default_url_options(protocol: Tenant.root_uri.scheme, host: Tenant.root_uri.host, port: Tenant.root_uri.port)

  post '/graphql', to: 'graphql#execute' unless Rails.env.production?
  post '/csp-violation-report', to: 'csp_reports#create'

  get 'users/sign_in' => redirect('sign_in')
  get 'users/sign_up' => redirect('sign_up')
  get 'users/password' => redirect('password')
  get 'users/password/edit' => redirect(path: 'edit_password')

  # Self sign-up is a tenant setting (devise.sign_up_enabled), decided per request: the
  # single-page app reads it to show or hide the sign-up page, and
  # Users::RegistrationsController refuses #new and #create while it is off.
  as :user do
    constraints(->(_request) { !AppConfig.get('devise.sign_up_enabled') }) do
      get 'users/confirmation/new' => 'devise/sessions#new'
    end
  end
  devise_for :users, controllers: { registrations: 'users/registrations', omniauth_callbacks: 'users/omniauth', sessions: 'users/sessions', confirmations: 'users/confirmations', passwords: 'users/passwords' }

  authenticated :user, ->(u) { u.type == 'Admin' } do
    root to: 'pages#home', as: :admin_root
    get 'admin', to: 'pages#home'
    get 'mydb/*any', to: 'pages#home'
    get 'mydb', to: 'pages#home'
  end

  authenticated :user, ->(u) { u.type == 'Group' } do
    root to: 'pages#home', as: :group_root
    get 'group', to: 'pages#home'
    get 'mydb/*any', to: 'pages#home'
    get 'mydb', to: 'pages#home'
  end

  authenticated :user do
    root to: redirect('mydb/collection/all'), as: :authenticated_root
  end

  authenticate :user do
    get 'sfn_cb', to: 'pages#sfn_cb'
    get 'command_n_control', to: 'pages#home'
    get 'mydb/*any', to: 'pages#home'
    get 'mydb', to: 'pages#home'
    get 'molecule_moderator', to: 'pages#home'
    get 'converter_admin', to: 'pages#home'
    get 'generic_elements_admin', to: 'pages#home'
    get 'generic_segments_admin', to: 'pages#home'
    get 'generic_datasets_admin', to: 'pages#home'
  end

  namespace :users do
    get  'two_factor_auth/request_enable'
    # GET asks for confirmation, POST performs it — see the controller.
    get  'two_factor_auth/request_disable'
    post 'two_factor_auth/disable'
    post 'two_factor_auth/verify'
  end

  get 'editor', to: 'pages#home'

  # route for the radar oauth callback
  namespace :oauth do
    get 'radar/archive', to: 'radar#archive'
    get 'radar/callback', to: 'radar#callback'
    get 'radar/select', to: 'radar#select'
    post 'radar/select', to: 'radar#select'
    get 'radar/export', to: 'radar#export'
  end

  get 'home', to: 'pages#home'
  get 'about', to: 'pages#home'
  get 'command_n_control', to: 'pages#home'

  get 'sign_in', to: 'pages#home'
  get 'sign_up', to: 'pages#home'
  get 'password', to: 'pages#home'
  get 'edit_password', to: 'pages#home'
  get 'new_confirmation', to: 'pages#home'

  get 'admin', to: 'pages#home'

  mount API => '/'

  mount GrapeSwaggerRails::Engine => '/swagger'

  root to: redirect('home')
end

# rubocop: enable Metrics/BlockLength, Layout/LineLength, Style/FrozenStringLiteralComment
