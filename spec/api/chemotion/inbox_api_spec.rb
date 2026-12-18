# frozen_string_literal: true

# rubocop:disable RSpec/NestedGroups, Rails/SkipsModelValidations, RSpec/AnyInstance

require 'rails_helper'

describe Chemotion::InboxAPI do
  context 'with authorized user logged in' do
    let(:user) { create(:person) }

    before do
      allow_any_instance_of(WardenAuthentication).to receive(:current_user).and_return(user)
    end

    describe 'samples resource' do
      let(:collection) { create(:collection, user: user) }
      let(:sample_short) { create(:sample, name: 'JB-R581-A', creator: user, collections: [collection]) }
      let(:sample_exact_a) { create(:sample, name: 'JB-R23-A', creator: user, collections: [collection]) }
      let(:sample_exact_b) { create(:sample, name: 'JB-R23-B', creator: user, collections: [collection]) }
      let(:sample_no_suffix) { create(:sample, name: 'JB-R23', creator: user, collections: [collection]) }
      let(:sample_external_digit) do
        create(:sample, name: 'unrelated', external_label: 'JB-R23', creator: user, collections: [collection])
      end

      before do
        sample_short
        sample_exact_a
        sample_exact_b
      end

      describe 'get samples by sample name' do
        let(:search_string) { 'R23' }

        before { get "/api/v1/inbox/samples?search_string=#{search_string}" }

        it 'return fitting samples' do
          expect(JSON.parse(response.body)['samples'].size).to eq(2)
        end
      end

      describe 'get samples by sample name ending with a digit' do
        let(:search_string) { 'R23.pdf' }

        before do
          sample_no_suffix
          get "/api/v1/inbox/samples?search_string=#{search_string}"
        end

        it 'returns samples whose name ends with a digit' do
          names = JSON.parse(response.body)['samples'].pluck('name')
          expect(names).to include('JB-R23')
        end
      end

      describe 'get samples by external label ending with a digit' do
        let(:search_string) { 'R23.pdf' }

        before do
          sample_external_digit
          get "/api/v1/inbox/samples?search_string=#{search_string}"
        end

        it 'returns samples whose external_label ends with a digit' do
          ids = JSON.parse(response.body)['samples'].pluck('id')
          expect(ids).to include(sample_external_digit.id)
        end
      end

      describe 'get samples by a filename with a trailing counter before the extension' do
        let(:search_string) { 'JB-R23-A_2.pdf' }

        before { get "/api/v1/inbox/samples?search_string=#{search_string}" }

        it 'ignores the counter' do
          names = JSON.parse(response.body)['samples'].pluck('name')
          expect(names).to eq(['JB-R23-A'])
        end
      end

      describe 'get samples by a filename with a trailing letter part before the extension' do
        let(:search_string) { 'JB-R23-A_UV.pdf' }

        before { get "/api/v1/inbox/samples?search_string=#{search_string}" }

        it 'ignores the part after the underscore' do
          names = JSON.parse(response.body)['samples'].pluck('name')
          expect(names).to eq(['JB-R23-A'])
        end
      end

      describe 'get samples by a filename with several underscore parts' do
        let(:search_string) { 'JB-R23-A_UV_2.pdf' }

        before { get "/api/v1/inbox/samples?search_string=#{search_string}" }

        it 'strips only the last part' do
          expect(JSON.parse(response.body)['samples']).to be_empty
        end
      end

      describe 'get samples by a filename whose last underscore part is not alphanumeric' do
        let(:search_string) { 'JB-R23-A_UV-Vis.pdf' }

        before { get "/api/v1/inbox/samples?search_string=#{search_string}" }

        it 'keeps the part' do
          expect(JSON.parse(response.body)['samples']).to be_empty
        end
      end

      describe 'get samples by a substring of a sample name' do
        let(:search_string) { 'JB-R2.pdf' }

        before { get "/api/v1/inbox/samples?search_string=#{search_string}" }

        it 'suggests every sample containing it' do
          names = JSON.parse(response.body)['samples'].pluck('name')
          expect(names).to contain_exactly('JB-R23-A', 'JB-R23-B')
        end
      end

      describe 'get samples by a filename that is only an underscore part' do
        let(:search_string) { '_2.pdf' }

        before { get "/api/v1/inbox/samples?search_string=#{search_string}" }

        it 'returns no samples' do
          expect(JSON.parse(response.body)['samples']).to be_empty
        end
      end

      describe 'get samples by a filename with a bare trailing underscore' do
        let(:search_string) { 'JB-R23-A_.pdf' }

        before { get "/api/v1/inbox/samples?search_string=#{search_string}" }

        it 'keeps the underscore' do
          expect(JSON.parse(response.body)['samples']).to be_empty
        end
      end

      describe 'get samples by a prefixed filename' do
        let(:search_string) { 'SVS-1265.jpg' }
        let!(:sample_prefixed) do
          create(:sample, name: 'SVS-1265-B', creator: user, collections: [collection])
        end

        before do
          create(:sample, name: 'unrelated', external_label: '1265', creator: user, collections: [collection])
          create(:sample, name: 'ARZ-1265', creator: user, collections: [collection])
          get "/api/v1/inbox/samples?search_string=#{search_string}"
        end

        it 'does not match samples that only share the number' do
          ids = JSON.parse(response.body)['samples'].pluck('id')
          expect(ids).to eq([sample_prefixed.id])
        end
      end

      describe 'get samples by sample short label' do
        let(:search_string) { "#{user.name_abbreviation}-1.pdf" }

        before { get "/api/v1/inbox/samples?search_string=#{search_string}" }

        it 'return fitting sample' do
          expect(JSON.parse(response.body)['samples'].size).to eq(1)
        end
      end

      # /api/v1/inbox/samples/:sample_id?analyses_id=:analyses_id
      describe 'assign attachment to to sample' do
        let(:inbox_container) { create(:inbox_container_with_attachments) }
        let(:attachment) { inbox_container.attachments.first }
        let(:params) { { attachment_id: attachment.id } }

        before do
          attachment.update_columns(created_for: user.id)
        end

        describe 'post attachment' do
          before { post "/api/v1/inbox/samples/#{sample_exact_a.id}", params: params, as: :json }

          it 'return moved samples' do
            expect(JSON.parse(response.body)['container']['container_type']).to eq('dataset')
            expect(JSON.parse(response.body)['container']['attachments'].count).to eq(1)
          end
        end
      end
    end

    describe 'reactions resource' do
      let(:collection) { create(:collection, user_id: user.id) }
      let(:reaction_short) { create(:reaction, name: 'JB-R581-A', creator: user) }
      let(:reaction_exact_a) { create(:reaction, name: 'JB-R23-A', creator: user) }
      let(:reaction_exact_b) { create(:reaction, name: 'JB-R23-B', creator: user) }

      before do
        CollectionsReaction.create!(reaction: reaction_short, collection: collection)
        CollectionsReaction.create!(reaction: reaction_exact_a, collection: collection)
        CollectionsReaction.create!(reaction: reaction_exact_b, collection: collection)
      end

      describe 'get reactions by reaction name' do
        let(:search_string) { 'R23' }

        before { get "/api/v1/inbox/reactions?search_string=#{search_string}" }

        it 'return fitting reactions' do
          expect(JSON.parse(response.body)['reactions'].size).to eq(2)
        end
      end

      describe 'get reactions by a filename that is only an underscore part' do
        before { get '/api/v1/inbox/reactions?search_string=_UV.jpg' }

        it 'returns no reactions' do
          expect(JSON.parse(response.body)['reactions']).to be_empty
        end
      end

      describe 'get reactions by reaction short label' do
        let(:search_string) { "#{user.name_abbreviation}-R1.jpg" }

        before { get "/api/v1/inbox/reactions?search_string=#{search_string}" }

        it 'return fitting reaction' do
          expect(JSON.parse(response.body)['reactions'].size).to eq(1)
        end
      end

      describe 'get reactions by a filename with an upper-case variation suffix' do
        let(:search_string) { 'R23-V2.pdf' }

        before { get "/api/v1/inbox/reactions?search_string=#{search_string}" }

        it 'strips the suffix consistently with the case-insensitive variation extraction' do
          json = JSON.parse(response.body)
          expect(json['reactions'].size).to eq(2)
          expect(json['reactions'].first['variation']).to eq('2')
        end
      end

      describe 'get reactions by a filename with a variation suffix followed by more text' do
        let!(:reaction_with_suffix) { create(:reaction, name: 'JB-R99-old', creator: user) }
        let(:search_string) { 'R99-v5-old.pdf' }

        before do
          CollectionsReaction.create!(reaction: reaction_with_suffix, collection: collection)
          get "/api/v1/inbox/reactions?search_string=#{search_string}"
        end

        it 'strips only the variation marker, not the trailing text, and still finds the reaction' do
          json = JSON.parse(response.body)
          expect(json['reactions'].size).to eq(1)
          expect(json['reactions'].first['variation']).to eq('5')
        end
      end

      # /api/v1/inbox/reactions/:reaction_id?analyses_id=:analyses_id
      describe 'assign attachment to to reaction' do
        let(:inbox_container) { create(:inbox_container_with_attachments) }
        let(:attachment) { inbox_container.attachments.first }
        let(:params) { { attachment_id: attachment.id } }

        before do
          attachment.update_columns(created_for: user.id)
        end

        describe 'post attachment' do
          before { post "/api/v1/inbox/reactions/#{reaction_exact_a.id}", params: params, as: :json }

          it 'return moved reactions' do
            expect(JSON.parse(response.body)['container']['container_type']).to eq('dataset')
            expect(JSON.parse(response.body)['container']['attachments'].count).to eq(1)
          end
        end
      end
    end

    describe 'GET /api/v1/inbox' do
      context 'when fetching the inbox' do
        let!(:inbox_container_root) { create(:inbox_container_root) }
        let!(:inbox_container_child_first) do
          create(:inbox_container_with_attachments,
                 name: '1-Dev',
                 number_of_attachments: 2,
                 created_at: Time.zone.parse('2023-10-08 12:00:00'))
        end
        let!(:inbox_container_child_second) do
          create(:inbox_container_with_attachments,
                 name: '2-Dev',
                 number_of_attachments: 3,
                 created_at: Time.zone.parse('2023-11-08 12:00:00'))
        end

        before do
          inbox_container_root.children << inbox_container_child_first
          inbox_container_root.children << inbox_container_child_second
          inbox_container_root.save!

          user.container = inbox_container_root
        end

        it 'returns the inbox contents sorted by name as default' do
          get '/api/v1/inbox', params: { cnt_only: false }

          expect(JSON.parse(response.body)['inbox']['children'].size).to eq(2)
          expect(JSON.parse(response.body)['inbox']['children'].pluck('id')).to eq(
            [
              inbox_container_child_first.id,
              inbox_container_child_second.id,
            ],
          )
        end

        it 'gives error for invalid value for sort_column' do
          get '/api/v1/inbox', params: { cnt_only: false, sort_column: 'not_allowed' }

          expect(response).to have_http_status(:bad_request)
          expect(JSON.parse(response.body)['error']).to eq('sort_column does not have a valid value')
        end
      end
    end
  end
end

# rubocop:enable RSpec/NestedGroups, Rails/SkipsModelValidations, RSpec/AnyInstance
