# frozen_string_literal: true

# == Schema Information
#
# Table name: metadata
#
#  id            :bigint           not null, primary key
#  collection_id :integer
#  metadata      :jsonb
#  deleted_at    :datetime
#  created_at    :datetime         not null
#  updated_at    :datetime         not null
#

class Metadata < ApplicationRecord
  acts_as_paranoid
  belongs_to :collection

  def table_of_contents
    # fetch all molecules for this collection and create toc
    molecules = Molecule.joins(:samples).joins(:collections).where(collections: { id: collection.id }).distinct
    molecule_names = molecules.map do |molecule|
      mn = "[#{molecule.sum_formular}]"
      mn << " #{molecule.iupac_name}]" if molecule.iupac_name
    end
    molecule_names.join("\n")
  end

  # TODO: Extract all radar specific methods into a service object to keep the model clean
  # rubocop:disable Metrics/AbcSize, Metrics/CyclomaticComplexity, Metrics/MethodLength, Metrics/PerceivedComplexity
  def to_radar_json
    app_config = AppConfig.new
    radar_config = {
      email: app_config.get_value('radar.url'),
      backlink: app_config.get_value('radar.backlink'),
      publisher: app_config.get_value('radar.publisher'),
      resource: app_config.get_value('radar.resource'),
      resourceType: app_config.get_value('radar.resourceType'),
      softwareName: app_config.get_value('radar.softwareName'),
      softwareVersion: app_config.get_value('radar.softwareVersion'),
    }
    raise 'RADAR credentials not initialized!' if radar_config.any? { |_key, value| value.blank? }

    radar_metadata = {
      'technicalMetadata' => {
        'retentionPeriod' => 10,
        'archiveDate' => Time.now.utc.to_i,
        'publishDate' => Time.now.utc.to_i,
        'responsibleEmail' => radar_config[:email],
        'publicationBacklink' => radar_config[:backlink],
        'schema' => {
          'key' => 'RDDM',
          'version' => '9.1',
        },
      },
      'descriptiveMetadata' => {
        'descriptions' => {
          'description' => [{
            value: @table_of_contents, # TODO: Fix this broken call, it's a method now, not an instance variable
            descriptionType: 'TABLE_OF_CONTENTS',
          }],
        },
        'productionYear' => Time.now.utc.year,
        'publicationYear' => Time.now.utc.year,
        'language' => 'ENG',
        'publisher' => {
          'value' => radar_config[:publisher],
        },
        'resource' => {
          'value' => radar_config[:resource],
          'resourceType' => radar_config[:resourceType],
        },
        'software' => {
          'softwareType' => [{
            'type' => 'RESOURCE_PRODUCTION',
            'softwareName' => [{
              'value' => radar_config[:softwareName],
              'softwareVersion' => radar_config[:softwareVersion],
            }],
          }],
        },
      },
    }

    radar_metadata['descriptiveMetadata']['title'] = metadata['title'] if metadata['title']

    if metadata['description']
      radar_metadata['descriptiveMetadata']['descriptions']['description'] << {
        value: metadata['description'],
        descriptionType: 'ABSTRACT',
      }
    end

    if metadata['subjectAreas']
      radar_metadata['descriptiveMetadata']['subjectAreas'] = {
        'subjectArea' => metadata['subjectAreas'],
      }
    end

    if metadata['keywords']
      radar_metadata['descriptiveMetadata']['keywords'] = {
        'keyword' => metadata['keywords'].map { |keyword| { value: keyword } },
      }
    end

    if metadata['creators']
      radar_metadata['descriptiveMetadata']['creators'] = {
        'creator' => metadata['creators'].map do |creator|
          radar_creator = {
            'creatorName' => "#{creator['givenName']} #{creator['familyName']}",
            'givenName' => creator['givenName'],
            'familyName' => creator['familyName'],
          }

          if creator['orcid'].present?
            radar_creator['nameIdentifier'] = [{
              value: creator['orcid'],
              schemeURI: 'http://orcid.org',
              nameIdentifierScheme: 'ORCID',
            }]
          end

          if creator['affiliations']
            radar_creator['creatorAffiliation'] = {
              value: creator['affiliations'][0]['affiliation'],
            }
          end

          radar_creator
        end,
      }
    end

    if metadata['contributors']
      radar_metadata['descriptiveMetadata']['contributors'] = {
        'contributor' => metadata['contributors'].map do |contributor|
          radar_contributor = {
            'contributorName' => "#{contributor['givenName']} #{contributor['familyName']}",
            'contributorType' => contributor['contributorType'],
            'givenName' => contributor['givenName'],
            'familyName' => contributor['familyName'],
          }

          if contributor['orcid'].present?
            radar_contributor['nameIdentifier'] = [{
              value: contributor['orcid'],
              schemeURI: 'http://orcid.org',
              nameIdentifierScheme: 'ORCID',
            }]
          end

          if contributor['affiliations']
            radar_contributor['contributorAffiliation'] = {
              value: contributor['affiliations'][0]['affiliation'],
            }
          end

          radar_contributor
        end,
      }
    end

    if metadata['alternateIdentifiers']
      radar_metadata['descriptiveMetadata']['alternateIdentifiers'] = {
        'alternateIdentifier' => metadata['alternateIdentifiers'],
      }
    end

    if metadata['relatedIdentifiers']
      radar_metadata['descriptiveMetadata']['relatedIdentifiers'] = {
        'relatedIdentifier' => metadata['relatedIdentifiers'],
      }
    end

    if metadata['rightsHolders']
      radar_metadata['descriptiveMetadata']['rightsHolders'] = {
        'rightsHolder' => metadata['rightsHolders'].map { |rights_holder| { value: rights_holder } },
      }
    end

    radar_metadata['descriptiveMetadata']['rights'] = metadata['rights'][0] if metadata['rights']

    if metadata['fundingReferences']
      radar_metadata['descriptiveMetadata']['fundingReferences'] = {
        'fundingReference' => metadata['fundingReferences'].map do |funding_reference|
          radar_funding_reference = {
            funderName: funding_reference['funderName'],
          }

          if funding_reference['funderIdentifier'].present?
            radar_funding_reference['funderIdentifier'] = {
              value: funding_reference['funderIdentifier'],
              type: funding_reference['funderIdentifierType'] || 'OTHER',
            }
          end

          if funding_reference['awardNumber'].present?
            radar_funding_reference['awardNumber'] = funding_reference['awardNumber']
          end

          radar_funding_reference['awardURI'] = funding_reference['awardURI'] if funding_reference['awardURI'].present?

          if funding_reference['awardTitle'].present?
            radar_funding_reference['awardTitle'] = funding_reference['awardTitle']
          end

          radar_funding_reference
        end,
      }
    end

    radar_metadata.to_json
  end
  # rubocop:enable Metrics/AbcSize, Metrics/CyclomaticComplexity, Metrics/MethodLength, Metrics/PerceivedComplexity

  def set_radar_ids(dataset_id, file_id)
    radar_url = AppConfig.get('radar.url')
    metadata['datasetId'] = dataset_id
    metadata['datasetUrl'] = "#{radar_url}/radar/en/dataset/#{dataset_id}"
    metadata['fileId'] = file_id
    metadata['fileUrl'] = "#{radar_url}/radar/en/file/#{file_id}"
    save!
  end

  def reset_radar_ids
    metadata['datasetId'] = nil
    metadata['datasetUrl'] = nil
    metadata['fileId'] = nil
    metadata['fileUrl'] = nil
    save!
  end
end
