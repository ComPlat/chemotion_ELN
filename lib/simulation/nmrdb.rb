require 'net/http'

# NMR DB
class Simulation::Nmrdb
  attr_reader :molfile
  def initialize(args)
    @molfile = args.fetch(:molfile)
  end

  def fetch
    { response_1h: response_1h, response_13c: response_13c }
  end

  private

  def url_1h
    @url_1h ||= AppConfig.get('nmrdb_url_1h')
  end

  def url_13c
    @url_13c ||= AppConfig.get('nmrdb_url_13c')
  end

  def response(uri)
    response = Net::HTTP.post_form(uri, "molfile" => molfile)
    response.is_a?(Net::HTTPSuccess) ? response.body : nil
  end

  def response_1h
    @response_1h = valid_1h(response(URI(url_1h))) if url_1h.present?
  end

  def response_13c
    @response_13c = valid_13c(response(URI(url_13c))) if url_13c.present?
  end

  def valid_1h(response)
    response && JSON.parse(response)["spinus"] ? response : nil
  end

  def valid_13c(response)
    response && JSON.parse(response)["resultLog"] == "finished OK" ? response : nil
  end
end
