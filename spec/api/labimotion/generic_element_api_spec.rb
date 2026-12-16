# frozen_string_literal: true

require 'rails_helper'

describe Labimotion::GenericElementAPI do
  include_context 'api request authorization context'

  # generic_user carries the Designer right (profile data generic_admin) and owns the collection.
  let!(:designer) { create(:generic_user, first_name: 'Amy', last_name: 'Happy') }
  let!(:other_user) { create(:user, first_name: 'Other', last_name: 'User') }
  let!(:ek) { create(:element_klass, name: 'ElementKlass2') }
  let!(:el) { create(:element, element_klass: ek) }
  let(:c1) { create(:collection, user_id: designer.id) }
  let(:container) do
    { id: c1.id, attachments: [], children: c1.children, is_new: false, is_deleted: false, name: 'container' }
  end
  let(:properties) do
    { eln: { version: '0.0.2', base_revision: '0.0.1', current_revision: 0 },
      uuid: 'uuid', layers: {}, select_options: {} }
  end

  before do
    Labimotion::CollectionsElement.create!(element: el, collection: c1)
  end

  describe 'elements, reached through an ELN collection' do
    context 'when signed in as the collection owner' do
      let(:user) { designer }

      it 'creates an element' do
        post '/api/v1/generic_elements',
             params: { element_klass: ek, name: 'Name of new element', container: container, properties: properties },
             as: :json

        expect(response).to have_http_status(201)
        expect(JSON.parse(response.body).dig('element', 'name')).to eq 'Name of new element'
      end
    end

    context 'when signed in as a user outside the collection' do
      let(:user) { other_user }

      it 'refuses to update the element' do
        put "/api/v1/generic_elements/#{el.id}",
            params: { id: el.id, name: 'New Name', container: container, properties: properties }, as: :json

        expect(response).to have_http_status(401)
      end
    end
  end

  describe 'templates, reached through the Designer right' do
    context 'when signed in with the Designer right' do
      let(:user) { designer }

      it 'updates an element template' do
        post '/api/v1/generic_elements/update_element_klass', params: { id: ek.id, label: 'New Label' }

        expect(response).to have_http_status(201)
        expect(JSON.parse(response.body)['label']).to eq 'New Label'
      end
    end

    context 'when signed in without the Designer right' do
      let(:user) { other_user }

      it 'refuses to update an element template' do
        post '/api/v1/generic_elements/update_element_klass', params: { id: ek.id, label: 'New Label' }

        expect(response).to have_http_status(401)
      end
    end
  end
end
