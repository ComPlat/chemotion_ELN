# frozen_string_literal: true

require 'rails_helper'

RSpec.describe Chemotion::AdminAffiliationAPI do
  let!(:admin) { create(:admin) }
  let!(:user) { create(:person) }
  let!(:suggestion) { create(:affiliation_suggestion, user: user, organization: 'KIT', department: 'IOC') }
  let(:warden_instance) { instance_double(WardenAuthentication) }

  describe 'GET /api/v1/admin/affiliation_suggestions' do
    before { allow(WardenAuthentication).to receive(:new).and_return(warden_instance) }

    context 'when admin' do
      before { allow(warden_instance).to receive(:current_user).and_return(admin) }

      it 'lists pending suggestions' do
        get '/api/v1/admin/affiliation_suggestions'
        expect(response).to have_http_status(:ok)
        expect(parsed_json_response.length).to eq(1)
      end

      it 'includes the ror_id so the edit modal round-trips it on approve' do
        get '/api/v1/admin/affiliation_suggestions'
        expect(parsed_json_response.first).to have_key('ror_id')
      end
    end

    context 'when the user is an affiliation moderator' do
      let(:moderator) { create(:person) }

      before do
        moderator.profile.update!(data: moderator.profile.data.merge('affiliation_moderator' => true))
        allow(warden_instance).to receive(:current_user).and_return(moderator)
      end

      it 'lists pending suggestions' do
        get '/api/v1/admin/affiliation_suggestions'
        expect(response).to have_http_status(:ok)
      end
    end

    context 'when the user is not an admin' do
      before { allow(warden_instance).to receive(:current_user).and_return(user) }

      it 'returns 401' do
        get '/api/v1/admin/affiliation_suggestions'
        expect(response).to have_http_status(:unauthorized)
      end
    end
  end

  describe 'PUT /api/v1/admin/affiliation_suggestions/:id/approve' do
    let(:mail_double) { instance_double(ActionMailer::MessageDelivery, deliver_later: nil) }
    let(:mailer_double) { class_double(AffiliationMailer, suggestion_approved: mail_double) }

    before do
      allow(WardenAuthentication).to receive(:new).and_return(warden_instance)
      allow(warden_instance).to receive(:current_user).and_return(admin)
      stub_const('AffiliationMailer', mailer_double)
      allow(Chemotion::RorService).to receive(:find).with('04t3en479')
                                                    .and_return({ ror_id: '04t3en479', country: 'Germany',
                                                                  name: 'Karlsruhe Institute of Technology' })
    end

    it 'refuses a ROR id the registry does not know', :aggregate_failures do
      allow(Chemotion::RorService).to receive(:find).with('0abcdef12').and_return(nil)
      put "/api/v1/admin/affiliation_suggestions/#{suggestion.id}/approve", params: { ror_id: '0abcdef12' }

      expect(response).to have_http_status(422)
      expect(response.parsed_body['error']).to include('not a known ROR id')
      expect(suggestion.reload).to be_pending
    end

    it 'answers 503 and keeps the suggestion pending when ROR is unreachable', :aggregate_failures do
      allow(Chemotion::RorService).to receive(:find).and_raise(Chemotion::RorService::Unavailable)
      sugg = create(:affiliation_suggestion, user: user, organization: 'KIT', department: nil, ror_id: '04t3en479')
      put "/api/v1/admin/affiliation_suggestions/#{sugg.id}/approve"

      expect(response).to have_http_status(503)
      expect(sugg.reload).to be_pending
    end

    it 'takes the country from ROR, not from the suggestion' do
      sugg = create(:affiliation_suggestion, user: user, organization: 'KIT', department: 'IOC',
                                             country: 'France', ror_id: '04t3en479')
      put "/api/v1/admin/affiliation_suggestions/#{sugg.id}/approve"
      expect(Affiliation.find(sugg.reload.affiliation_id).country).to eq('Germany')
    end

    it 'creates a UserAffiliation and marks suggestion approved', :aggregate_failures do
      expect do
        put "/api/v1/admin/affiliation_suggestions/#{suggestion.id}/approve"
      end.to change(UserAffiliation, :count).by(1)

      expect(response).to have_http_status(:ok)
      expect(suggestion.reload).to be_approved
      expect(suggestion.reload.affiliation_id).not_to be_nil
    end

    it 'applies edited fields before approving', :aggregate_failures do
      put "/api/v1/admin/affiliation_suggestions/#{suggestion.id}/approve", params: { department: 'ITC' }
      expect(response).to have_http_status(:ok)
      expect(suggestion.reload.department).to eq('ITC')
      expect(Affiliation.find(suggestion.affiliation_id).department).to eq('ITC')
    end

    it 'refuses to approve when the reviewer clears the organization', :aggregate_failures do
      expect do
        put "/api/v1/admin/affiliation_suggestions/#{suggestion.id}/approve", params: { organization: '' }
      end.not_to change(UserAffiliation, :count)

      expect(response).to have_http_status(422)
      expect(suggestion.reload).to be_pending
      expect(mail_double).not_to have_received(:deliver_later)
    end

    it 'drops the old ROR id when the reviewer clears it', :aggregate_failures do
      suggestion.update!(ror_id: '04t3en479')
      put "/api/v1/admin/affiliation_suggestions/#{suggestion.id}/approve",
          params: { organization: 'Foo GmbH', ror_id: '' }
      expect(response).to have_http_status(:ok)
      expect(Affiliation.find(suggestion.reload.affiliation_id)).to have_attributes(organization: 'Foo GmbH',
                                                                                    ror_id: nil)
    end

    it 'reuses the registry row matched by ROR id instead of duplicating the organization', :aggregate_failures do
      existing = Affiliation.create!(organization: 'Karlsruhe Institute of Technology', ror_id: '04t3en479')
      sugg = create(:affiliation_suggestion, user: user, organization: 'KIT', department: nil, ror_id: '04t3en479')

      expect do
        put "/api/v1/admin/affiliation_suggestions/#{sugg.id}/approve"
      end.not_to change(Affiliation, :count)

      expect(sugg.reload.affiliation_id).to eq(existing.id)
    end

    it 'canonicalizes a case-variant organization on approval', :aggregate_failures do
      Affiliation.create!(organization: 'Zewail City', country: 'Germany')
      sugg = create(:affiliation_suggestion, user: user, organization: 'zewail city', department: nil)

      expect do
        put "/api/v1/admin/affiliation_suggestions/#{sugg.id}/approve"
      end.not_to change(Affiliation, :count)

      expect(Affiliation.find(sugg.reload.affiliation_id).organization).to eq('Zewail City')
    end

    it "matches the department only within the suggestion's organization", :aggregate_failures do
      registry = { 'Org A' => 'chemistry', 'Org B' => 'Chemistry' }
      registry.each { |org, dept| Affiliation.create!(organization: org, department: dept, country: 'Germany') }
      suggestions = registry.map do |org, dept|
        create(:affiliation_suggestion, user: user, organization: org, department: dept.upcase, group: 'New',
                                        country: 'Germany')
      end
      suggestions.each { |sugg| put "/api/v1/admin/affiliation_suggestions/#{sugg.id}/approve" }

      expect(Affiliation.where(organization: 'Org A').distinct.pluck(:department)).to eq(['chemistry'])
      expect(Affiliation.where(organization: 'Org B').distinct.pluck(:department)).to eq(['Chemistry'])
    end

    it 'carries the suggestion from/to dates onto the created user affiliation', :aggregate_failures do
      dated = create(:affiliation_suggestion,
                     user: user, organization: 'KIT', department: 'IPC',
                     from: '2020-01-01', to: '2022-12-31')

      put "/api/v1/admin/affiliation_suggestions/#{dated.id}/approve"

      ua = user.user_affiliations.find_by(affiliation_id: dated.reload.affiliation_id)
      expect(ua.from).to eq(Date.new(2020, 1, 1))
      expect(ua.to).to eq(Date.new(2022, 12, 31))
    end

    it 'copies the ROR id onto the created affiliation' do
      with_ror = create(
        :affiliation_suggestion, user: user, organization: 'KIT', department: 'IFG', ror_id: '04t3en479'
      )
      put "/api/v1/admin/affiliation_suggestions/#{with_ror.id}/approve"
      expect(Affiliation.find(with_ror.reload.affiliation_id).ror_id).to eq('04t3en479')
    end

    it 'repoints the edited user affiliation instead of creating a new one' do
      original = Affiliation.create!(organization: 'KIT', department: 'IBCS', country: 'Germany')
      ua = UserAffiliation.create!(user: user, affiliation: original)
      sugg = create(:affiliation_suggestion,
                    user: user, organization: 'KIT', department: 'IBCS', group: 'Levkin',
                    country: 'Germany', target_user_affiliation_id: ua.id)

      put "/api/v1/admin/affiliation_suggestions/#{sugg.id}/approve"

      expect(ua.reload.affiliation.group).to eq('Levkin')
      expect(UserAffiliation.where(user: user).count).to eq(1)
    end

    it 'clears an end date the user removed in the edit', :aggregate_failures do
      original = Affiliation.create!(organization: 'KIT', department: 'IBCS', country: 'Germany')
      ua = UserAffiliation.create!(user: user, affiliation: original, from: Date.new(2026, 10, 5),
                                   to: Date.new(2026, 10, 30))
      sugg = create(:affiliation_suggestion,
                    user: user, organization: 'KIT', department: 'IBCS', group: 'Levkin', country: 'Germany',
                    from: Date.new(2026, 10, 5), to: nil, target_user_affiliation_id: ua.id)

      put "/api/v1/admin/affiliation_suggestions/#{sugg.id}/approve"

      expect(ua.reload.to).to be_nil
      expect(ua.from).to eq(Date.new(2026, 10, 5))
    end

    it 'drops the edited row when the user already holds the target affiliation', :aggregate_failures do
      target = Affiliation.create!(organization: 'KIT', department: 'IOC', country: 'Germany')
      edited = Affiliation.create!(organization: 'KIT', department: 'IBCS', country: 'Germany')
      UserAffiliation.create!(user: user, affiliation: target)
      editing = UserAffiliation.create!(user: user, affiliation: edited)
      sugg = create(:affiliation_suggestion,
                    user: user, organization: 'KIT', department: 'IOC',
                    country: 'Germany', target_user_affiliation_id: editing.id)

      put "/api/v1/admin/affiliation_suggestions/#{sugg.id}/approve"

      expect(user.user_affiliations.count).to eq(1)
      expect(user.affiliations.map(&:department)).to eq(['IOC'])
    end
  end

  describe 'PUT /api/v1/admin/affiliation_suggestions/:id/reject' do
    let(:mail_double) { instance_double(ActionMailer::MessageDelivery, deliver_later: nil) }
    let(:mailer_double) { class_double(AffiliationMailer, suggestion_rejected: mail_double) }

    before do
      allow(WardenAuthentication).to receive(:new).and_return(warden_instance)
      allow(warden_instance).to receive(:current_user).and_return(admin)
      stub_const('AffiliationMailer', mailer_double)
    end

    it 'marks suggestion rejected' do
      put "/api/v1/admin/affiliation_suggestions/#{suggestion.id}/reject"
      expect(response).to have_http_status(:ok)
      expect(suggestion.reload).to be_rejected
    end
  end
end
