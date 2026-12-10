# frozen_string_literal: true

RSpec.describe Chemotion::AdminAPI do
  let!(:admin1) { create(:admin) }

  before do
    allow_any_instance_of(WardenAuthentication).to receive(:current_user).and_return(admin1)
  end

  describe 'GET /api/v1/admin/jobs' do
    before do
      Delayed::Job.create(handler: 'Do something')
      get '/api/v1/admin/jobs'
    end

    it 'returns the right http status' do
      expect(response).to have_http_status :ok
    end

    it 'returns a response with jobs' do
      expect(parsed_json_response['jobs'].size).to eq 1
    end
  end

  describe 'PUT /api/v1/admin/jobs/restart' do
    it 'returns the right http status' do
      failed_job = Delayed::Job.create(failed_at: DateTime.now, handler: 'Do something')
      put '/api/v1/admin/jobs/restart', params: { id: failed_job.id }
      expect(response).to have_http_status :ok
    end
  end

  describe 'GET /api/v1/admin/jobs/queue_task' do
    it 'queues a known task' do
      allow(AdminJob).to receive(:perform_later)
      get '/api/v1/admin/jobs/queue_task', params: { task: 'rerender_reactions' }
      expect(response).to have_http_status(:no_content)
      expect(AdminJob).to have_received(:perform_later).with('rerender_reactions')
    end

    it 'rejects an unknown task' do
      allow(AdminJob).to receive(:perform_later)
      get '/api/v1/admin/jobs/queue_task', params: { task: 'install_ketcher2' }
      expect(response).to have_http_status(:bad_request)
      expect(AdminJob).not_to have_received(:perform_later)
    end
  end

  describe 'GET /api/v1/admin/listLocalCollector/all' do
    before do
      get '/api/v1/admin/listLocalCollector/all'
    end

    it 'returns the right http status' do
      expect(response).to have_http_status(:ok)
    end

    it 'returns a response with an array of collectors' do
      expect(parsed_json_response['listLocalCollector']).to be_a Array
    end
  end

  describe 'GET /api/v1/admin/users/byname' do
    let(:person) { create(:person) }
    let(:group) { create(:group) }
    let(:person_obj) { JSON.parse(Entities::UserSimpleEntity.new(person).to_json) }
    let(:group_obj) { JSON.parse(Entities::UserSimpleEntity.new(group).to_json) }

    describe 'with group type' do
      before do
        get "/api/v1/admin/users/byname?name=#{group.last_name[0..3]}&type=Group"
      end

      it 'returns the right http status' do
        expect(response).to have_http_status(:ok)
      end

      it 'returns a response with an array of groups' do
        expect(parsed_json_response['users']).to include(group_obj)
      end
    end

    describe 'with person type' do
      before do
        get "/api/v1/admin/users/byname?name=#{person.last_name[0..3]}&type=Person"
      end

      it 'returns the right http status' do
        expect(response).to have_http_status(:ok)
      end

      it 'returns a response with an array of people' do
        expect(parsed_json_response['users']).to include(person_obj)
      end
    end

    describe 'with person and group type' do
      before do
        get "/api/v1/admin/users/byname?name=#{person.last_name[0..3]}&type=Person,Group"
      end

      it 'returns the right http status' do
        expect(response).to have_http_status(:ok)
      end

      it 'returns a response with an array of people' do
        expect(parsed_json_response['users']).to include(person_obj)
      end
    end

    describe 'with no type' do
      before do
        get "/api/v1/admin/users/byname?name=#{person.last_name[0..3]}"
      end

      it 'returns the right http status' do
        expect(response).to have_http_status(:ok)
      end

      it 'returns a response with an array of people' do
        expect(parsed_json_response['users']).to include(person_obj)
      end
    end
  end

  describe 'POST /api/v1/admin/olsEnableDisable' do
    let(:dir) { Pathname.new(Dir.mktmpdir) }
    let!(:root) { OlsTerm.create!(owl_name: 'chmo', term_id: 'CHMO:1', label: 'root') }
    let!(:middle) { OlsTerm.create!(owl_name: 'chmo', term_id: 'CHMO:2', label: 'middle', parent: root) }
    let!(:same_id_elsewhere) { OlsTerm.create!(owl_name: 'rxno', term_id: 'CHMO:2', label: 'other') }

    before do
      OlsTerm.create!(owl_name: 'chmo', term_id: 'CHMO:3', label: 'leaf', parent: middle)
      allow(OlsTerms::PublicFiles).to receive(:default_dir).and_return(dir)
      post '/api/v1/admin/olsEnableDisable/', params: { owl_name: 'chmo', disableIds: ['CHMO:2 | middle'] }
    end

    after { FileUtils.remove_entry(dir) }

    # The fetcher (AdminFetcher.olsTermDisableEnable) treats success as status 204;
    # this pins that contract so a status change can't silently break the admin UI.
    it 'returns 204 No Content on success' do
      expect(response).to have_http_status(:no_content)
    end

    it 'switches the term in the given ontology only' do
      expect(middle.reload.is_enabled).to be false
      expect(same_id_elsewhere.reload.is_enabled).to be true
    end

    it 'writes the full tree with the switched term disabled' do
      tree = JSON.parse(dir.join('chmo.json').read)['ols_terms']
      expect(tree.dig(0, 'children', 0)).to include('value' => 'CHMO:2 | middle', 'is_enabled' => false)
    end

    it 'writes the picker tree with the enabled leaf under its nearest enabled ancestor' do
      tree = JSON.parse(dir.join('chmo.edited.json').read)['ols_terms']
      expect(tree.first['title']).to eq OlsTerm::NODE_RECENTLY_SELECTED[:title]
      expect(tree.dig(1, 'value')).to eq 'CHMO:1 | root'
      expect(tree.dig(1, 'children').pluck('value')).to eq ['CHMO:3 | leaf']
    end
  end

  describe 'POST /api/v1/admin/olsEnableDisable for BAO' do
    let(:dir) { Pathname.new(Dir.mktmpdir) }

    before { allow(OlsTerms::PublicFiles).to receive(:default_dir).and_return(dir) }

    after { FileUtils.remove_entry(dir) }

    def edited_root
      tree = JSON.parse(dir.join('bao.edited.json').read)['ols_terms']
      tree.find { |term| term['term_id'] == 'BAO:0002753' }
    end

    context 'without an imported BAO ontology' do
      before { OlsTerm.create!(owl_name: 'chmo', term_id: 'CHMO:0000001', label: 'other ontology') }

      %i[enableIds disableIds].each do |action|
        it "rejects #{action} without writing the BAO files" do
          post '/api/v1/admin/olsEnableDisable/', params: { owl_name: 'bao', action => ['BAO:0002753'] }

          expect(response).to have_http_status(:unprocessable_entity)
          expect(dir.join('bao.json')).not_to exist
        end
      end
    end

    context 'with child-before-parent terms' do
      before do
        OlsTerm.import_owl('bao', Rails.root.join('spec/fixtures/ontologies/bao_child_before_parent.owl').to_s)
      end

      it 'lists the child under the root when its intermediate parent is disabled' do
        post '/api/v1/admin/olsEnableDisable/', params: { owl_name: 'bao', disableIds: ['BAO:0000001'] }

        expect(response).to have_http_status(:no_content)
        expect(edited_root.fetch('children').pluck('term_id')).to eq(['BAO:0000002'])
      end

      it 'lists the child under its intermediate parent when that parent is re-enabled' do
        post '/api/v1/admin/olsEnableDisable/', params: { owl_name: 'bao', disableIds: ['BAO:0000001'] }
        post '/api/v1/admin/olsEnableDisable/', params: { owl_name: 'bao', enableIds: ['BAO:0000001'] }

        expect(response).to have_http_status(:no_content)
        parent = edited_root.fetch('children')
        expect(parent.pluck('term_id')).to eq(['BAO:0000001'])
        expect(parent.first.fetch('children').pluck('term_id')).to eq(['BAO:0000002'])
      end

      it 'allows re-enabling terms when every imported BAO term is disabled' do
        OlsTerm.where(owl_name: 'bao').find_each { |term| term.update!(is_enabled: false) }

        post '/api/v1/admin/olsEnableDisable/', params: { owl_name: 'bao', enableIds: ['BAO:0000002'] }

        expect(response).to have_http_status(:no_content)
        expect(OlsTerm.find_by!(owl_name: 'bao', term_id: 'BAO:0000002').is_enabled).to be(true)
      end
    end
  end

  describe 'POST /api/v1/admin/olsEnableDisable for an ontology without terms' do
    before do
      allow(OlsTerms::PublicFiles).to receive(:write)
      post '/api/v1/admin/olsEnableDisable/', params: { owl_name: 'chmo', disableIds: ['CHMO:2 | middle'] }
    end

    it 'returns 422 and leaves the served files alone' do
      expect(response).to have_http_status(:unprocessable_entity)
      expect(OlsTerms::PublicFiles).not_to have_received(:write)
    end
  end

  describe 'POST /api/v1/admin/importOlsTerms' do
    let(:owl) { Tempfile.new(['chmo', '.owl']) }
    let(:file) { Rack::Test::UploadedFile.new(owl.path, 'application/rdf+xml', original_filename: 'chmo.owl') }
    let!(:existing) { OlsTerm.create!(owl_name: 'chmo', term_id: 'CHMO:1', label: 'existing') }

    before do
      allow(OlsTerms::PublicFiles).to receive(:write)
      allow(OlsTerm).to receive(:disable_branch_by).and_call_original
    end

    after { owl.close! }

    context 'with an OWL file in RDF/XML' do
      before do
        owl.write(<<~XML)
          <?xml version="1.0"?>
          <rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#"
                   xmlns:owl="http://www.w3.org/2002/07/owl#"
                   xmlns:rdfs="http://www.w3.org/2000/01/rdf-schema#">
            <owl:Class rdf:about="http://purl.obolibrary.org/obo/CHMO_0000001">
              <rdfs:label>colorimetry</rdfs:label>
            </owl:Class>
          </rdf:RDF>
        XML
        owl.flush
        post '/api/v1/admin/importOlsTerms/', params: { file: file }
      end

      it 'replaces the terms of the ontology named by the file' do
        expect(OlsTerm.where(owl_name: 'chmo').pluck(:term_id)).to eq ['CHMO:0000001']
      end

      it 'disables the BFO:0000002 branch of the imported ontology only' do
        expect(OlsTerm).to have_received(:disable_branch_by).with(owl_name: 'chmo', term_id: 'BFO:0000002')
      end

      it 'rewrites the public files of the imported ontology' do
        expect(OlsTerms::PublicFiles).to have_received(:write).with('chmo')
      end
    end

    context 'with a file that is not RDF/XML' do
      before do
        owl.write("@prefix owl: <http://www.w3.org/2002/07/owl#> .\n")
        owl.flush
        post '/api/v1/admin/importOlsTerms/', params: { file: file }
      end

      it 'returns 422 and keeps the terms and the files' do
        expect(response).to have_http_status(:unprocessable_entity)
        expect(existing.reload).to be_present
        expect(OlsTerms::PublicFiles).not_to have_received(:write)
      end
    end
  end

  describe 'PUT /api/v1/admin/group_device/update/:id (action: NodeAdm)' do
    let!(:group_admin) { create(:person) }
    let!(:second_admin) { create(:person) }
    let!(:member) { create(:person) }
    let!(:group) { create(:group, admins: [group_admin], users: [group_admin, member]) }

    def execute_request(admin_id:, set_admin:)
      put "/api/v1/admin/group_device/update/#{group.id}", params: {
        action: 'NodeAdm', rootType: 'Group', actionType: 'Adm',
        admin_id: admin_id, set_admin: set_admin
      }
    end

    it 'promotes a person to group admin' do
      execute_request(admin_id: member.id, set_admin: true)
      expect(group.reload.admins.pluck(:id)).to include(member.id)
    end

    it 'demotes a co-admin' do
      UsersAdmin.create!(user_id: group.id, admin_id: second_admin.id)

      execute_request(admin_id: second_admin.id, set_admin: false)

      expect(group.reload.admins.pluck(:id)).not_to include(second_admin.id)
      expect(group.reload.admins.pluck(:id)).to include(group_admin.id)
    end

    # Regression: this action predates GroupAPI's last_admin? guard (#3398) and had no
    # protection of its own, so a System Admin could demote a group's sole admin here.
    it 'refuses to demote the sole admin with 422' do
      execute_request(admin_id: group_admin.id, set_admin: false)

      expect(response).to have_http_status(:unprocessable_entity)
      expect(group.reload.admins.pluck(:id)).to include(group_admin.id)
    end
  end

  describe 'PUT /api/v1/admin/group_device/update/:id (action: NodeDel)' do
    let!(:group_admin) { create(:person) }
    let!(:member) { create(:person) }
    let!(:group) { create(:group, admins: [group_admin, member], users: [group_admin, member]) }

    def execute_request(rm_users:)
      put "/api/v1/admin/group_device/update/#{group.id}", params: {
        action: 'NodeDel', rootType: 'Group', actionType: 'Person', rm_users: rm_users
      }
    end

    # Regression: this action used to also strip the target's admin relationship as a
    # side effect of removing membership, contradicting the invariant that group-admin
    # and group-member are independent (an admin who is also a member must keep their
    # admin role after being removed as a member here).
    it 'removes the membership but leaves the admin relationship intact' do
      execute_request(rm_users: [member.id])

      expect(group.reload.users.pluck(:id)).not_to include(member.id)
      expect(group.reload.admins.pluck(:id)).to include(member.id)
    end
  end
end
