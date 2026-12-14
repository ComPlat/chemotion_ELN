# frozen_string_literal: true

require 'schmooze'

module Chemotion
  class MetaSchmooze
    TERMINATION_TIMEOUT = 5

    attr_reader :schmooze_klass, :root, :env, :schmooze_methods, :schmooze_dependencies

    def initialize(schmooze_methods: {}, schmooze_dependencies: {}, var: {}, root: __dir__, env: {})
      @root = root
      @env = env
      @schmooze_methods = schmooze_methods
      @schmooze_dependencies = schmooze_dependencies
      compose_schmooze_class
      compose_schmooze_methods(var)
    end

    # rubocop:disable Style/OptionalBooleanParameter
    def execute(method, var = {}, recompose_all = false)
      if recompose_all
        compose_schmooze_methods(var)
      elsif var.present?
        var.each { |method_name, v| recompose_schmooze_method(method_name, v) }
      end
      schmooze = schmooze_klass.new(root, env)
      # One node process per call: always stop it, also when the conversion raises (see #terminate).
      begin
        schmooze.send(method)
      ensure
        terminate_quietly(schmooze)
      end
    end
    # rubocop:enable Style/OptionalBooleanParameter

    def recompose_schmooze_method(method_name, var = nil)
      script = schmooze_methods[method_name]
      compose_schmooze_method(method_name, script, var)
    end

    def respond_to_missing?(method, include_private = false)
      super
    end

    def method_missing(method_name, arg = nil)
      var = {}
      var[method_name] = arg
      execute(method_name, var)
    end

    private

    # The conversion's own error has to stay the one that surfaces, so a failure to clean up is
    # logged and nothing more.
    def terminate_quietly(schmooze)
      pid = schmooze.terminate(TERMINATION_TIMEOUT)
      return if pid.nil?

      Rails.logger.error("MetaSchmooze: node process #{pid} did not exit within #{TERMINATION_TIMEOUT} s")
    rescue StandardError => e
      Rails.logger.error("MetaSchmooze: terminating the node process failed with #{e.class}: #{e.message}")
    end

    def compose_schmooze_class
      @schmooze_klass = Class.new(Schmooze::Base) do
        # dependencies schmooze_dependencies

        # schmooze 0.2.0 (latest release) stops node only from a GC finalizer that waits for node to exit;
        # under Ruby 3.3 that wait hung the whole process. So: drop the finalizer, close the pipes (EOF on
        # stdin makes node exit) and wait at most `timeout` seconds. Returns nil once node is gone, else its pid.
        def terminate(timeout)
          ObjectSpace.undefine_finalizer(self)
          [@_schmooze_stdin, @_schmooze_stdout, @_schmooze_stderr].each do |io|
            io.close unless io.nil? || io.closed?
          end
          return if @_schmooze_process_thread.nil? || @_schmooze_process_thread.join(timeout)

          @_schmooze_process_thread.pid
        end
      end
      @schmooze_klass.send(:dependencies, schmooze_dependencies)
    end

    def compose_schmooze_methods(var = {})
      schmooze_methods.each do |method_name, script|
        compose_schmooze_method(method_name, script, var[method_name])
      end
    end

    def compose_schmooze_method(method_name, script, var = nil)
      case script
      when String
        schmooze_klass.send(:method, method_name, script)
      when Proc
        schmooze_klass.send(:method, method_name, script[var])
      end
    end
  end
end
