# frozen_string_literal: true

require 'rails_helper'

describe Chemotion::TextTemplateAPI do
  include_context 'api request authorization context'

  let(:url) { '/api/v1/text_templates/group' }
  let(:group_admin) { create(:person) }
  let(:member) { create(:person) }
  let(:outsider) { create(:person) }
  let!(:group) do
    create(:group, admins: [group_admin], users: [group_admin, member], first_name: 'NMR', last_name: 'Lab')
  end
  let(:other_group) { create(:group, admins: [outsider], users: [outsider]) }

  describe 'GET /api/v1/text_templates/group' do
    let!(:template) { create(:group_text_template, user: group, name: 'Workup') }

    before { create(:group_text_template, user: other_group) }

    context 'when called by a member' do
      let(:user) { member }

      it 'returns only the templates of the own groups, read only', :aggregate_failures do
        get url

        expect(response).to have_http_status(:ok)
        expect(parsed_json_response['text_templates'].pluck('id')).to eq([template.id])
        expect(parsed_json_response['text_templates'].first)
          .to include('group_id' => group.id, 'group_name' => 'NMR Lab', 'editable' => false)
      end
    end

    context 'when called by the group admin' do
      let(:user) { group_admin }

      it 'marks the templates as editable' do
        get url

        expect(parsed_json_response['text_templates'].first['editable']).to be(true)
      end
    end
  end

  describe 'POST /api/v1/text_templates/group' do
    let(:params) { { group_id: group.id, name: 'Workup', data: { text: 'WU' } } }

    context 'when called by the group admin' do
      let(:user) { group_admin }

      it 'creates the template for the group', :aggregate_failures do
        expect { post url, params: params }.to change(GroupTextTemplate, :count).by(1)
        expect(response).to have_http_status(:created)
        expect(GroupTextTemplate.last).to have_attributes(user_id: group.id, name: 'Workup')
      end

      it 'refuses a name the group already uses' do
        create(:group_text_template, user: group, name: 'Workup')
        post url, params: params

        expect(response).to have_http_status(:unprocessable_entity)
      end
    end

    context 'when called by a member who is not an admin' do
      let(:user) { member }

      it 'refuses it' do
        expect { post url, params: params }.not_to change(GroupTextTemplate, :count)
        expect(response).to have_http_status(:forbidden)
      end
    end
  end

  describe 'PUT /api/v1/text_templates/group/:id' do
    let(:template) { create(:group_text_template, user: group, name: 'Workup') }
    let(:params) { { name: 'Workup new', data: { text: 'WU' } } }

    context 'when called by the group admin' do
      let(:user) { group_admin }

      it 'updates the template' do
        put "#{url}/#{template.id}", params: params

        expect(template.reload.name).to eq('Workup new')
      end
    end

    context 'when called by a member who is not an admin' do
      let(:user) { member }

      it 'refuses it', :aggregate_failures do
        put "#{url}/#{template.id}", params: params

        expect(response).to have_http_status(:forbidden)
        expect(template.reload.name).to eq('Workup')
      end
    end
  end

  describe 'DELETE /api/v1/text_templates/group/:id' do
    let!(:template) { create(:group_text_template, user: group) }

    context 'when called by the group admin' do
      let(:user) { group_admin }

      it 'deletes the template' do
        expect { delete "#{url}/#{template.id}" }.to change(GroupTextTemplate, :count).by(-1)
      end
    end

    context 'when called by the admin of another group' do
      let(:user) { outsider }

      it 'refuses it' do
        expect { delete "#{url}/#{template.id}" }.not_to change(GroupTextTemplate, :count)
        expect(response).to have_http_status(:forbidden)
      end
    end
  end

  describe 'deleting the group' do
    let!(:template) { create(:group_text_template, user: group) }

    it 'deletes its text templates' do
      group.destroy!

      expect(GroupTextTemplate.exists?(template.id)).to be(false)
    end
  end
end
