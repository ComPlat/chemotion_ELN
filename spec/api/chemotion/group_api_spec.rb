# frozen_string_literal: true

require 'rails_helper'

describe Chemotion::GroupAPI do
  include_context 'api request authorization context'

  let(:group_admin) { create(:person) }
  let(:member) { create(:person) }
  let(:non_member) { create(:person) }
  let(:non_member_admin) { create(:person) }
  let(:admin_user) { create(:admin) }
  let!(:group) do
    create(
      :group, admins: [group_admin], users: [group_admin, member],
              first_name: 'Doe', last_name: 'Group Test'
    )
  end

  describe 'POST /api/v1/groups' do
    let(:params) do
      {
        first_name: 'My', last_name: 'Fanclub', email: 'jane.s@fan.club',
        name_abbreviation: 'JFC', users: [group_admin.id]
      }
    end
    let(:new_group) { Group.find_by(name_abbreviation: 'JFC') }

    before { post '/api/v1/groups', params: params }

    it 'creates a group of persons' do
      expect(new_group).to be_present
    end

    it 'adds the current user and the given users as members' do
      expect(new_group.users.pluck(:id)).to contain_exactly(user.id, group_admin.id)
    end

    it 'makes the creator the sole admin' do
      expect(new_group.admins.first).to eq(user)
      expect(user.administrated_accounts.where(name_abbreviation: 'JFC')).not_to be_empty
    end

    context 'when a group id is passed in users' do
      let(:params) do
        {
          first_name: 'My', last_name: 'Fanclub', email: 'jane.s@fan.club',
          name_abbreviation: 'JFC', users: [group_admin.id, group.id]
        }
      end

      it 'does not nest the other group as a member' do
        expect(new_group.users.pluck(:id)).to contain_exactly(user.id, group_admin.id)
      end
    end
  end

  describe 'GET /api/v1/groups' do
    let!(:own_group) { create(:group, admins: [user], users: [user], first_name: 'Own', last_name: 'Group') }

    # Lazy, so the groups created by let! in the nested contexts exist before the request.
    let(:ids) do
      get '/api/v1/groups'
      parsed_json_response['currentGroups'].pluck('id')
    end

    it "returns only the current user's groups" do
      expect(ids).to include(own_group.id)
      expect(ids).not_to include(group.id)
    end

    context 'when the user also administrates a group without being a member' do
      let!(:administrated_group) do
        create(:group, admins: [user], users: [member], first_name: 'Admin', last_name: 'Only')
      end

      it 'returns the memberships and the administrated group' do
        expect(ids).to contain_exactly(own_group.id, administrated_group.id)
      end
    end

    context 'when the user is member and admin of the same group' do
      it 'returns the group only once' do
        expect(ids.count(own_group.id)).to eq(1)
      end
    end

    context 'when the user only administrates groups' do
      let(:user) { non_member_admin }
      let!(:own_group) { create(:group, admins: [user], users: [member], first_name: 'Own', last_name: 'Group') }

      it 'returns the administrated groups' do
        expect(ids).to contain_exactly(own_group.id)
      end
    end

    context 'when called by a system Admin' do
      let(:user) { admin_user }
      let!(:own_group) { create(:group, admins: [group_admin], users: [admin_user]) }

      it 'returns the groups the admin is a member of' do
        expect(ids).to contain_exactly(own_group.id)
        expect(response).to have_http_status(:ok)
      end
    end

    context 'when the user is also a plain member of another group' do
      let!(:member_group) do
        create(:group, admins: [group_admin], users: [user], first_name: 'Member', last_name: 'Group')
      end

      it 'marks the administrated group as is_admin and the one the user is only a member of as not' do
        get '/api/v1/groups'
        flags = parsed_json_response['currentGroups'].to_h { |entry| [entry['id'], entry['is_admin']] }
        expect(flags).to eq(own_group.id => true, member_group.id => false)
      end
    end
  end

  describe 'GET /api/v1/groups as a system Admin' do
    let(:user) { admin_user }

    it 'answers with an empty list instead of failing', :aggregate_failures do
      get '/api/v1/groups'

      expect(response).to have_http_status(:ok)
      expect(parsed_json_response['currentGroups']).to eq([])
    end
  end

  describe 'POST /api/v1/groups/:id/messages' do
    subject(:execute_request) { post "/api/v1/groups/#{group.id}/messages", params: { content: 'Seminar at four' } }

    # A migration seeds the channel; the test database comes from db/schema.rb, which carries no
    # rows, so the spec creates it exactly like every other channel spec does.
    let!(:channel) { create(:channel, subject: Channel::GROUP_MESSAGE, channel_type: 8) }
    let(:notified_ids) { Notification.where(message: Message.last).pluck(:user_id) }

    context 'when called by the group admin' do
      let(:user) { group_admin }

      it 'notifies every member and the sender', :aggregate_failures do
        execute_request
        expect(response).to have_http_status(:created)
        expect(parsed_json_response['group_id']).to eq(group.id)
        expect(notified_ids).to contain_exactly(group_admin.id, member.id)
      end

      it 'sends the content on the group message channel' do
        execute_request
        expect(Message.last).to have_attributes(channel_id: channel.id, created_by: group_admin.id,
                                                content: { 'data' => 'Seminar at four' })
      end
    end

    context 'when the sending group admin is not a member' do
      let(:user) { group_admin }
      let(:group) { create(:group, admins: [group_admin], users: [member]) }

      it 'notifies the members and the sender' do
        execute_request
        expect(notified_ids).to contain_exactly(group_admin.id, member.id)
      end
    end

    context 'when the group has admins who are not members' do
      let(:user) { group_admin }
      let(:group) { create(:group, admins: [group_admin, non_member_admin], users: [member]) }

      it 'notifies them as well as the members' do
        execute_request
        expect(notified_ids).to contain_exactly(group_admin.id, non_member_admin.id, member.id)
      end
    end

    context 'when called by a system Admin' do
      let(:user) { admin_user }

      it 'sends the message' do
        expect { execute_request }.to change(Message, :count).by(1)
      end
    end

    context 'when called by a plain member' do
      let(:user) { member }

      it 'is forbidden and sends nothing', :aggregate_failures do
        expect { execute_request }.not_to change(Message, :count)
        expect(response).to have_http_status(:forbidden)
      end
    end

    context 'when called by a non-member' do
      let(:user) { non_member }

      it 'is forbidden' do
        execute_request
        expect(response).to have_http_status(:forbidden)
      end
    end

    context 'when the group does not exist' do
      let(:user) { group_admin }

      it 'returns 404' do
        post '/api/v1/groups/0/messages', params: { content: 'Seminar at four' }
        expect(response).to have_http_status(:not_found)
      end
    end

    context 'with content the message cannot carry' do
      let(:user) { group_admin }

      it 'refuses it and sends nothing', :aggregate_failures do
        { '   ' => 'is empty', 'x' * 2001 => 'is longer than 2000 characters' }.each do |content, reason|
          expect { post "/api/v1/groups/#{group.id}/messages", params: { content: content } }
            .not_to change(Message, :count)
          expect(response).to have_http_status(:unprocessable_entity)
          expect(parsed_json_response['error']).to include(reason)
        end
      end
    end
  end

  describe 'GET /api/v1/groups as a system Admin' do
    let(:user) { admin_user }

    it 'answers with an empty list instead of failing', :aggregate_failures do
      get '/api/v1/groups'

      expect(response).to have_http_status(:ok)
      expect(parsed_json_response['currentGroups']).to eq([])
    end
  end

  describe 'DELETE /api/v1/groups/:id' do
    subject(:execute_request) { delete "/api/v1/groups/#{group.id}" }

    context 'when called by the group admin' do
      let(:user) { group_admin }

      it 'destroys the group' do
        execute_request
        expect(Group.where(id: group.id)).to be_empty
        expect(parsed_json_response['destroyed_id']).to eq(group.id)
      end
    end

    context 'when called by a system Admin' do
      let(:user) { admin_user }

      it 'destroys the group' do
        execute_request
        expect(Group.where(id: group.id)).to be_empty
      end
    end

    context 'when called by a plain member' do
      let(:user) { member }

      it 'is unauthorized and does not destroy the group' do
        execute_request
        expect(response).to have_http_status(:unauthorized)
        expect(Group.where(id: group.id)).not_to be_empty
      end
    end

    context 'when called by a non-member' do
      let(:user) { non_member }

      it 'is unauthorized' do
        execute_request
        expect(response).to have_http_status(:unauthorized)
      end
    end

    context 'when called by an admin who is not a member' do
      let!(:group) do
        create(:group, admins: [group_admin, non_member_admin], users: [group_admin, member])
      end
      let(:user) { non_member_admin }

      it 'destroys the group' do
        execute_request
        expect(Group.where(id: group.id)).to be_empty
      end
    end

    context 'when the group does not exist' do
      let(:user) { group_admin }

      it 'returns 404' do
        delete '/api/v1/groups/0'
        expect(response).to have_http_status(:not_found)
      end
    end
  end

  describe 'POST /api/v1/groups/:id/members' do
    subject(:execute_request) { post "/api/v1/groups/#{group.id}/members", params: params, as: :json }

    let(:params) { { user_ids: [non_member.id] } }

    context 'when called by the group admin' do
      let(:user) { group_admin }

      it 'adds the members' do
        execute_request
        expect(group.reload.users.pluck(:id)).to include(non_member.id)
      end
    end

    context 'when called by a system Admin' do
      let(:user) { admin_user }

      it 'adds the members' do
        execute_request
        expect(group.reload.users.pluck(:id)).to include(non_member.id)
      end
    end

    context 'when called by a plain member' do
      let(:user) { member }

      it 'is unauthorized and does not add the members' do
        execute_request
        expect(response).to have_http_status(:unauthorized)
        expect(group.reload.users.pluck(:id)).not_to include(non_member.id)
      end
    end

    context 'when called by a non-member' do
      let(:user) { non_member }

      it 'is unauthorized' do
        execute_request
        expect(response).to have_http_status(:unauthorized)
      end
    end

    context 'when called by an admin who is not a member' do
      let!(:group) do
        create(:group, admins: [group_admin, non_member_admin], users: [group_admin, member])
      end
      let(:user) { non_member_admin }

      it 'adds the members' do
        execute_request
        expect(group.reload.users.pluck(:id)).to include(non_member.id)
      end
    end
  end

  describe 'DELETE /api/v1/groups/:id/members/:user_id' do
    subject(:execute_request) { delete "/api/v1/groups/#{group.id}/members/#{target.id}" }

    context 'when the group admin removes another member' do
      let(:user) { group_admin }
      let(:target) { member }

      it 'removes the member' do
        execute_request
        expect(group.reload.users.pluck(:id)).not_to include(member.id)
      end
    end

    context 'when called by a system Admin' do
      let(:user) { admin_user }
      let(:target) { member }

      it 'removes the member' do
        execute_request
        expect(group.reload.users.pluck(:id)).not_to include(member.id)
      end
    end

    context 'when a member removes themself (leave)' do
      let(:user) { member }
      let(:target) { member }

      it 'removes self from the group' do
        execute_request
        expect(group.reload.users.pluck(:id)).not_to include(member.id)
      end
    end

    context 'when the removed member is also an admin' do
      let!(:group) do
        create(:group, admins: [group_admin, second_admin], users: [group_admin, second_admin, member])
      end
      let(:second_admin) { create(:person) }
      let(:user) { group_admin }
      let(:target) { second_admin }

      it 'removes the membership but leaves the admin relationship intact' do
        execute_request
        expect(group.reload.users.pluck(:id)).not_to include(second_admin.id)
        expect(group.reload.admins.pluck(:id)).to include(second_admin.id)
      end
    end

    context 'when removing the membership of the sole remaining admin' do
      let(:user) { group_admin }
      let(:target) { group_admin }

      it 'removes the membership and leaves them as a non-member admin' do
        execute_request
        expect(group.reload.users.pluck(:id)).not_to include(group_admin.id)
        expect(group.reload.admins.pluck(:id)).to include(group_admin.id)
      end
    end

    context 'when a plain member tries to remove someone else' do
      let(:user) { member }
      let(:target) { group_admin }

      it 'is unauthorized and does not remove the target' do
        execute_request
        expect(response).to have_http_status(:unauthorized)
        expect(group.reload.users.pluck(:id)).to include(group_admin.id)
      end
    end

    context 'when called by a non-member' do
      let(:user) { non_member }
      let(:target) { member }

      it 'is unauthorized' do
        execute_request
        expect(response).to have_http_status(:unauthorized)
      end
    end

    context 'when called by an admin who is not a member' do
      let!(:group) do
        create(:group, admins: [group_admin, non_member_admin], users: [group_admin, member])
      end
      let(:user) { non_member_admin }
      let(:target) { member }

      it 'removes the member' do
        execute_request
        expect(group.reload.users.pluck(:id)).not_to include(member.id)
      end
    end
  end

  describe 'POST /api/v1/groups/:id/admins/:user_id' do
    subject(:execute_request) { post "/api/v1/groups/#{group.id}/admins/#{member.id}" }

    context 'when called by the group admin' do
      let(:user) { group_admin }

      it 'promotes the member to admin' do
        execute_request
        expect(group.reload.admins.pluck(:id)).to include(member.id)
      end
    end

    context 'when called by a system Admin' do
      let(:user) { admin_user }

      it 'promotes the member to admin' do
        execute_request
        expect(group.reload.admins.pluck(:id)).to include(member.id)
      end
    end

    context 'when called by a plain member' do
      let(:user) { member }

      it 'is unauthorized and does not promote' do
        execute_request
        expect(response).to have_http_status(:unauthorized)
        expect(group.reload.admins.pluck(:id)).not_to include(member.id)
      end
    end

    context 'when called by an admin who is not a member' do
      let!(:group) do
        create(:group, admins: [group_admin, non_member_admin], users: [group_admin, member])
      end
      let(:user) { non_member_admin }

      it 'promotes the member to admin' do
        execute_request
        expect(group.reload.admins.pluck(:id)).to include(member.id)
      end
    end

    context 'when the target id is another group' do
      subject(:execute_request) { post "/api/v1/groups/#{group.id}/admins/#{other_group.id}" }

      let(:other_group) { create(:group, admins: [non_member], users: [non_member]) }
      let(:user) { group_admin }

      it 'does not promote the other group to admin' do
        execute_request
        expect(group.reload.admins.pluck(:id)).not_to include(other_group.id)
      end
    end
  end

  describe 'DELETE /api/v1/groups/:id/admins/:user_id' do
    subject(:execute_request) { delete "/api/v1/groups/#{group.id}/admins/#{target.id}" }

    context 'when the group has more than one admin' do
      let!(:group) do
        create(:group, admins: [group_admin, second_admin], users: [group_admin, second_admin, member])
      end
      let(:second_admin) { create(:person) }
      let(:user) { group_admin }
      let(:target) { second_admin }

      it 'demotes the target admin' do
        execute_request
        expect(group.reload.admins.pluck(:id)).not_to include(second_admin.id)
      end
    end

    context 'when the target is the sole remaining admin' do
      let(:user) { group_admin }
      let(:target) { group_admin }

      it 'refuses with 422 and keeps the admin' do
        execute_request
        expect(response).to have_http_status(:unprocessable_entity)
        expect(group.reload.admins.pluck(:id)).to include(group_admin.id)
      end
    end

    context 'when called by a plain member' do
      let(:user) { member }
      let(:target) { group_admin }

      it 'is unauthorized' do
        execute_request
        expect(response).to have_http_status(:unauthorized)
      end
    end

    context 'when called by an admin who is not a member' do
      let!(:group) do
        create(:group, admins: [group_admin, non_member_admin], users: [group_admin, member])
      end
      let(:user) { non_member_admin }
      let(:target) { group_admin }

      it 'demotes the target admin' do
        execute_request
        expect(group.reload.admins.pluck(:id)).not_to include(group_admin.id)
      end
    end
  end

  describe 'group-scope enforcement against the admin of another group' do
    let(:other_admin) { create(:person) }
    let(:user) { other_admin }

    before { create(:group, admins: [other_admin], users: [other_admin]) }

    it 'denies destroying group B' do
      delete "/api/v1/groups/#{group.id}"
      expect(response).to have_http_status(:unauthorized)
      expect(Group.where(id: group.id)).not_to be_empty
    end

    it 'denies adding members to group B' do
      post "/api/v1/groups/#{group.id}/members", params: { user_ids: [other_admin.id] }, as: :json
      expect(response).to have_http_status(:unauthorized)
      expect(group.reload.users.pluck(:id)).not_to include(other_admin.id)
    end

    it 'denies removing members of group B' do
      delete "/api/v1/groups/#{group.id}/members/#{member.id}"
      expect(response).to have_http_status(:unauthorized)
      expect(group.reload.users.pluck(:id)).to include(member.id)
    end

    it 'denies promoting members of group B' do
      post "/api/v1/groups/#{group.id}/admins/#{member.id}"
      expect(response).to have_http_status(:unauthorized)
      expect(group.reload.admins.pluck(:id)).not_to include(member.id)
    end

    it 'denies demoting the admin of group B' do
      delete "/api/v1/groups/#{group.id}/admins/#{group_admin.id}"
      expect(response).to have_http_status(:unauthorized)
      expect(group.reload.admins.pluck(:id)).to include(group_admin.id)
    end
  end

  # Session and JWT callers must resolve current_user the same way (detect_current_user).
  describe 'group-admin authorization via JWT' do
    include_context 'api request jwt context'

    let(:jwt_user) { group_admin }

    it 'authorizes the group admin exactly like a session caller' do
      post "/api/v1/groups/#{group.id}/admins/#{member.id}", headers: jwt_request_header
      expect(group.reload.admins.pluck(:id)).to include(member.id)
    end

    it 'denies a JWT caller who is not a group admin' do
      jwt_stranger = create(:person)
      token = JsonWebToken.encode({ user_id: jwt_stranger.id }, purpose: :login)
      post "/api/v1/groups/#{group.id}/admins/#{member.id}",
           headers: { Authorization: "Bearer #{token}" }
      expect(response).to have_http_status(:unauthorized)
    end
  end
end
